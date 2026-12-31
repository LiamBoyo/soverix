// SPDX-License-Identifier: AGPL-3.0-or-later

import {randomUUID} from 'node:crypto';
import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import type {GuildService} from '@app/api/guild/services/GuildService';
import {createRequestCache} from '@app/api/middleware/RequestCacheMiddleware';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import type {Guild} from '@app/api/models/Guild';
import type {GuildMember} from '@app/api/models/GuildMember';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {wakeSoverixAutoRole} from '@app/api/soverix_automation/SoverixAutoRoleHooks';
import {
	soverixAutoRoleRepository as autoRoles,
	SOVERIX_AUTO_ROLE_EVERYONE,
	type SoverixAutoRoleDueRow,
	type SoverixAutoRoleGuildRow,
	type SoverixAutoRoleMemberRow,
} from '@app/api/soverix_automation/SoverixAutoRoleRepository';
import {
	areSoverixSelfAssignableRolesOn,
	findSoverixAutoRoleProblems,
	soverixAutoRoleSettings,
} from '@app/api/soverix_automation/SoverixAutoRoleService';
import {soverixVerificationRetryAt} from '@app/api/soverix_automation/SoverixVerificationWait';
import {isSoverixRulesPendingIn} from '@app/api/soverix_onboarding/SoverixOnboardingGate';
import {soverixOnboardingRepository as onboarding} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';
import {getSoverixRulesSince} from '@app/api/soverix_onboarding/SoverixOnboardingSections';
import {mapWithConcurrency} from '@app/api/utils/ConcurrencyUtils';
import {GuildFeatures} from '@fluxer/constants/src/GuildConstants';
import {UserFlags} from '@fluxer/constants/src/UserConstants';
import type {LoggerInterface} from '@fluxer/logger/src/LoggerInterface';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';

/*
 * The worker cron soverixAutoRoleTick runs while anything is due. Every condition is read again here, so it does not
 * matter why a member is looked at, or how often. A due row goes away only after its member was dealt with: after a
 * crash the member is looked at again, and a role they already have is not given twice.
 */

const BATCH = 50;
const SWEEP_BATCH = 500;
const CONCURRENCY = 4;
const SWEEP_CONCURRENCY = 20;
const LOCK_KEY = 'svx:autorole:lock';
const LOCK_TTL_SECONDS = 120;
/** How often a community that cannot give roles now (a raid, a problem in the settings) is looked at. */
const BLOCKED_RETRY_MS = 5 * 60_000;
/** After an error. */
const ERROR_RETRY_MS = 60_000;
const GONE_FLAGS = UserFlags.DELETED | UserFlags.SELF_DELETED;

export interface SoverixAutoRoleDeps {
	guildService: Pick<GuildService, 'members'>;
	logger: LoggerInterface;
}

interface ActiveGuild {
	guild: Guild;
	settings: SoverixAutoRoleGuildRow;
	/** Set when the roles wait for the rules of the onboarding, see isSoverixRulesPendingIn. */
	rulesSince: Date | null;
}

/** null: nothing to do here. 'blocked': the members wait. */
async function loadGuild(guildId: GuildID): Promise<ActiveGuild | 'blocked' | null> {
	const guilds = getGuildRepository();
	const [settings, guild, roles] = await Promise.all([
		autoRoles.getGuild(guildId),
		guilds.findUnique(guildId),
		guilds.listRoles(guildId),
	]);
	// Turning it on again looks at everyone who still waits.
	if (!guild || !settings?.enabled) return null;
	if (guild.features.has(GuildFeatures.RAID_DETECTED)) return 'blocked';
	const problems = findSoverixAutoRoleProblems(
		soverixAutoRoleSettings(settings),
		guild,
		roles,
		await areSoverixSelfAssignableRolesOn(),
	);
	if (problems.length > 0) return 'blocked';
	if (!(await autoRoles.needsRules(guildId))) return {guild, settings, rulesSince: null};
	// Without rules nobody can accept them, so nobody gets a role until they are back or the condition is removed.
	const rulesSince = await getSoverixRulesSince(guildId);
	return rulesSince === null ? 'blocked' : {guild, settings, rulesSince};
}

/** Rounded, so the members of a community share one row however many of them were due. */
async function retryGuildLater(guildId: GuildID): Promise<void> {
	const at = (Math.floor(Date.now() / BLOCKED_RETRY_MS) + 1) * BLOCKED_RETRY_MS;
	await autoRoles.schedule(guildId, SOVERIX_AUTO_ROLE_EVERYONE, at);
}

async function wakeEveryone(guildId: GuildID): Promise<void> {
	let after = SOVERIX_AUTO_ROLE_EVERYONE;
	for (;;) {
		const rows = await autoRoles.listMembers(guildId, after, SWEEP_BATCH);
		await mapWithConcurrency(rows, SWEEP_CONCURRENCY, ({user_id: userId}) => wakeSoverixAutoRole(guildId, userId));
		const last = rows.at(-1);
		if (!last || rows.length < SWEEP_BATCH) return;
		after = last.user_id;
	}
}

type Verdict =
	| {kind: 'gone'}
	| {kind: 'ready'; member: GuildMember}
	/** `at` is missing when only an event can help (SoverixAutoRoleHooks). */
	| {kind: 'wait'; at?: number};

async function judge({guild, settings, rulesSince}: ActiveGuild, waiting: SoverixAutoRoleMemberRow): Promise<Verdict> {
	const member = await getGuildRepository().getMember(guild.id, waiting.user_id);
	if (member?.joinedAt.getTime() !== waiting.joined_at.getTime()) return {kind: 'gone'};
	const user = await getUserRepository().findUnique(waiting.user_id);
	if (!user || user.isBot || (user.flags & GONE_FLAGS) !== 0n) return {kind: 'gone'};
	if (settings.accept_role_id !== null && !member.roleIds.has(settings.accept_role_id)) return {kind: 'wait'};
	if (
		rulesSince !== null &&
		isSoverixRulesPendingIn(await onboarding.getMember(guild.id, waiting.user_id), rulesSince)
	) {
		return {kind: 'wait'};
	}
	const now = Date.now();
	const times = [
		member.communicationDisabledUntil?.getTime() ?? 0,
		member.joinedAt.getTime() + settings.delay_minutes * 60_000,
		soverixVerificationRetryAt(guild, member, user) ?? 0,
	].filter((time) => time > now);
	return times.length > 0 ? {kind: 'wait', at: Math.max(...times)} : {kind: 'ready', member};
}

/** Returns whether the member got a role. */
async function handleMember(deps: SoverixAutoRoleDeps, active: ActiveGuild, userId: UserID): Promise<boolean> {
	const guildId = active.guild.id;
	const waiting = await autoRoles.getMember(guildId, userId);
	if (!waiting) return false;
	const verdict = await judge(active, waiting);
	if (verdict.kind === 'wait') {
		if (verdict.at !== undefined) await autoRoles.schedule(guildId, userId, verdict.at);
		return false;
	}
	let given = false;
	if (verdict.kind === 'ready') {
		for (const roleId of active.settings.role_ids ?? []) {
			if (verdict.member.roleIds.has(roleId) || waiting.declined_role_ids?.has(roleId)) continue;
			await deps.guildService.members.systemAddMemberRole({
				targetId: userId,
				guildId,
				roleId,
				initiatorId: SYSTEM_USER_ID,
				requestCache: createRequestCache(),
				keepTemporary: true,
			});
			given = true;
		}
	}
	// From here on the roles are the business of the member and the moderators.
	await autoRoles.deleteMember(guildId, userId);
	return given;
}

/** Returns how many members got a role. */
export async function runSoverixAutoRoleTick(deps: SoverixAutoRoleDeps): Promise<number> {
	// Turned off, everything stays as it is and goes on when it is turned on again.
	if (!(await autoRoles.isSwitchedOn()) || !(await automation.isEnabled())) return 0;
	const kv = getKVClient();
	const token = randomUUID();
	if (!(await kv.acquireLock(LOCK_KEY, token, LOCK_TTL_SECONDS))) return 0;
	let given = 0;
	try {
		const guilds = new Map<GuildID, ReturnType<typeof loadGuild>>();
		const findGuild = (id: GuildID) => {
			const known = guilds.get(id) ?? loadGuild(id);
			guilds.set(id, known);
			return known;
		};
		// One turn for a member who is due more than once: two at the same time would both give the role.
		const turns = new Map<string, Array<SoverixAutoRoleDueRow>>();
		const handled: Array<SoverixAutoRoleDueRow> = [];
		for (const due of await autoRoles.listDue(BATCH)) {
			const key = `${due.guild_id}:${due.user_id}`;
			turns.set(key, [...(turns.get(key) ?? []), due]);
		}
		await mapWithConcurrency([...turns.values()], CONCURRENCY, async (rows) => {
			const {guild_id: guildId, user_id: userId} = rows[0]!;
			try {
				const active = await findGuild(guildId);
				if (active === 'blocked') {
					// Nobody waits any more: then there is nothing to come back for.
					if ((await autoRoles.listMembers(guildId, SOVERIX_AUTO_ROLE_EVERYONE, 1)).length > 0) {
						await retryGuildLater(guildId);
					}
				} else if (active) {
					if (userId === SOVERIX_AUTO_ROLE_EVERYONE) await wakeEveryone(guildId);
					else if (await handleMember(deps, active, userId)) given += 1;
				}
			} catch (error) {
				deps.logger.warn(
					{error, guildId: guildId.toString(), userId: userId.toString()},
					'Soverix automation could not give the automatic roles',
				);
				await autoRoles.schedule(guildId, userId, Date.now() + ERROR_RETRY_MS);
			}
			handled.push(...rows);
		});
		await autoRoles.removeDue(handled);
	} finally {
		await kv.releaseLock(LOCK_KEY, token);
	}
	return given;
}

/** For the cron: a tick with nothing due is not even started. */
export async function hasSoverixAutoRoleWork(): Promise<boolean> {
	return (await autoRoles.isSwitchedOn()) && (await autoRoles.hasDue());
}

export const soverixAutoRoleTickTask: WorkerTaskHandler = async (_payload, helpers) => {
	const {getWorkerDependencies} = await import('@app/api/worker/WorkerContext');
	await runSoverixAutoRoleTick({guildService: getWorkerDependencies().guildService, logger: helpers.logger});
};
