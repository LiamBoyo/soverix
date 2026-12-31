// SPDX-License-Identifier: AGPL-3.0-or-later

import {createChannelID, type GuildID, type RoleID, type UserID} from '@app/api/BrandedTypes';
import type {GatewayDispatchEvent} from '@app/api/constants/Gateway';
import type {GuildService} from '@app/api/guild/services/GuildService';
import {Logger} from '@app/api/Logger';
import type {RequestCache} from '@app/api/middleware/RequestCacheMiddleware';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import type {Guild} from '@app/api/models/Guild';
import type {GuildMember} from '@app/api/models/GuildMember';
import {queueSoverixWelcome} from '@app/api/soverix_automation/SoverixAutomationHooks';
import {wakeSoverixAutoRole} from '@app/api/soverix_automation/SoverixAutoRoleHooks';
import {soverixAutoRoleRepository as autoRoles} from '@app/api/soverix_automation/SoverixAutoRoleRepository';
import {areSoverixSelfAssignableRolesOn} from '@app/api/soverix_automation/SoverixAutoRoleService';
import {soverixVerificationRetryAt} from '@app/api/soverix_automation/SoverixVerificationWait';
import {soverixOnboardingCache} from '@app/api/soverix_onboarding/SoverixOnboardingCache';
import {
	onboardingDisabledError,
	onboardingNotAvailableError,
	onboardingRoleLimitError,
	onboardingRoleUnavailableError,
	rulesChangedError,
	rulesRequiredError,
} from '@app/api/soverix_onboarding/SoverixOnboardingErrors';
import {isSoverixRulesPendingIn} from '@app/api/soverix_onboarding/SoverixOnboardingGate';
import {getSoverixOnboardingImage} from '@app/api/soverix_onboarding/SoverixOnboardingImage';
import {
	soverixOnboardingRepository as onboarding,
	readSoverixWaitingRoles,
	type SoverixOnboardingGuildRow,
	type SoverixOnboardingMemberRow,
	type SoverixOnboardingProgress,
} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';
import {
	hasSoverixOnboarding,
	hasSoverixRules,
	readSoverixOnboardingSections,
	type SoverixOnboardingStoredSection,
} from '@app/api/soverix_onboarding/SoverixOnboardingSections';
import {getSoverixViewableChannels} from '@app/api/soverix_server_home/SoverixServerHomeAccess';
import {isSoverixHomeTextBlocked} from '@app/api/soverix_server_home/SoverixServerHomeContent';
import {onSoverixHomeMemberJoined} from '@app/api/soverix_server_home/SoverixServerHomeHooks';
import {checkGuildVerificationWithGuildModel} from '@app/api/utils/GuildVerificationUtils';
import {
	canUseSelfAssignableRoleSection,
	evaluateSelfAssignableRolePick,
	guildOffersSelfAssignableRoles,
} from '@fluxer/constants/src/SelfAssignableRoleRules';
import {
	isSoverixOnboardingSectionType,
	SOVERIX_ONBOARDING_STATE_EVENT,
	SOVERIX_ONBOARDING_WELCOME_FALLBACK_MS,
} from '@fluxer/constants/src/SoverixOnboardingConstants';
import {FluxerError} from '@fluxer/errors/src/FluxerError';
import type {
	SoverixOnboardingListResponse,
	SoverixOnboardingResponse,
	SoverixOnboardingRoleResponse,
	SoverixOnboardingSection,
	SoverixOnboardingState,
	SoverixOnboardingStateEvent,
} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';

const WAITING_WRITE_ATTEMPTS = 5;

export async function assertSoverixOnboardingEnabled(): Promise<void> {
	if (!(await onboarding.isEnabled())) throw onboardingDisabledError();
}

const rulesSinceOf = (guild: SoverixOnboardingGuildRow | null): Date | null =>
	guild && hasSoverixRules(guild) ? guild.rules_since : null;

function toState(row: SoverixOnboardingMemberRow | null, rulesSince: Date | null): SoverixOnboardingState | null {
	if (!row) return null;
	return {
		finished: row.finished_at !== null,
		rules_pending: isSoverixRulesPendingIn(row, rulesSince),
		rules_accepted_at: row.rules_accepted_at?.toISOString() ?? null,
		step: row.step !== null && isSoverixOnboardingSectionType(row.step) ? row.step : null,
		channel_id: row.channel_id?.toString() ?? null,
		waiting_role_ids: readSoverixWaitingRoles(row).map(String),
	};
}

/** Tells the other devices too. A lost event only means that they learn it with their next request. */
async function announceState(guild: SoverixOnboardingGuildRow, userId: UserID): Promise<SoverixOnboardingState | null> {
	const guildId = guild.guild_id;
	const state = toState(await onboarding.getMember(guildId, userId), rulesSinceOf(guild));
	try {
		const data: SoverixOnboardingStateEvent = {guild_id: guildId.toString(), state};
		await getGatewayService().dispatchPresence({
			userId,
			event: SOVERIX_ONBOARDING_STATE_EVENT as GatewayDispatchEvent,
			data,
		});
	} catch (error) {
		Logger.warn({error, userId: userId.toString()}, 'Could not send the state of an onboarding');
	}
	return state;
}

// What members see

/** The self-assignable role sections that the onboarding shows, in the order of the community. */
export async function offeredSoverixRoleSections(
	guild: Guild,
	{role_section_ids: chosen}: SoverixOnboardingStoredSection,
): Promise<Array<string>> {
	if (!guildOffersSelfAssignableRoles(guild.features) || !(await areSoverixSelfAssignableRolesOn())) return [];
	return guild.selfAssignableRoleSections
		.filter((section) => section.roles.length > 0 && (!chosen || chosen.includes(section.id.toString())))
		.map((section) => section.id.toString());
}

/** Without what this member may not see, and what the instance forbids by now. null: nothing is left of it. */
async function visibleSection(
	{enabled: _enabled, ...section}: SoverixOnboardingStoredSection,
	context: {guild: Guild; viewer: GuildMember; hasImage: boolean; rulesPending: boolean},
): Promise<SoverixOnboardingSection | null> {
	const allowed = (text: string | undefined) => (text && !isSoverixHomeTextBlocked(text) ? text : '');
	if (section.type === 'intro') {
		const [title, text] = [allowed(section.title), allowed(section.text)];
		return title || text || context.hasImage ? {...section, title, text} : null;
	}
	if (section.type === 'rules') {
		const rules = (section.rules ?? []).filter(({title, text}) => allowed(title) && (!text || allowed(text)));
		// Somebody who has to accept them always needs the button.
		return rules.length > 0 || context.rulesPending ? {...section, rules} : null;
	}
	if (section.type === 'roles') {
		const ids = await offeredSoverixRoleSections(context.guild, {...section, enabled: true});
		return ids.length > 0 ? {...section, role_section_ids: ids} : null;
	}
	const viewable = await getSoverixViewableChannels(context.viewer.guildId, context.viewer.userId);
	const channels = (section.channels ?? [])
		.filter(({channel_id: id}) => viewable.has(createChannelID(BigInt(id))))
		.map((channel) => ({...channel, text: allowed(channel.text)}));
	return channels.length > 0 ? {...section, channels} : null;
}

export async function getSoverixOnboarding(viewer: GuildMember): Promise<SoverixOnboardingResponse> {
	const {guildId, userId} = viewer;
	const [row, member, guild] = await Promise.all([
		onboarding.getGuild(guildId),
		onboarding.getMember(guildId, userId),
		getGuildRepository().findUnique(guildId),
	]);
	const state = toState(member, rulesSinceOf(row));
	if (!guild || !hasSoverixOnboarding(row)) {
		return {enabled: false, sections: [], image: null, rules_version: row?.rules_version ?? 0, state};
	}
	const image = await getSoverixOnboardingImage(guildId);
	const context = {guild, viewer, hasImage: image !== null, rulesPending: state?.rules_pending === true};
	const sections = await Promise.all(
		readSoverixOnboardingSections(row)
			.filter(({enabled}) => enabled)
			.map((section) => visibleSection(section, context)),
	);
	return {
		enabled: true,
		sections: sections.filter((section) => section !== null),
		image,
		rules_version: row.rules_version,
		state,
	};
}

export async function listSoverixOnboardings(userId: UserID): Promise<SoverixOnboardingListResponse> {
	const guilds = await getGuildRepository().listUserGuilds(userId);
	const active = guilds.flatMap(({id}) => soverixOnboardingCache.get(id) ?? []);
	return {
		guilds: await Promise.all(
			active.map(async ({row, rulesSince}) => ({
				guild_id: row.guild_id.toString(),
				has_rules: hasSoverixRules(row),
				has_roles: readSoverixOnboardingSections(row).some(({type, enabled}) => type === 'roles' && enabled),
				state: toState(await onboarding.getMember(row.guild_id, userId), rulesSince),
			})),
		),
	};
}

// What members do

async function requireOnboarding(guildId: GuildID): Promise<SoverixOnboardingGuildRow> {
	const row = await onboarding.getGuild(guildId);
	if (!hasSoverixOnboarding(row)) throw onboardingNotAvailableError();
	return row;
}

export async function saveSoverixOnboardingProgress(
	{guildId, userId}: GuildMember,
	progress: SoverixOnboardingProgress,
): Promise<SoverixOnboardingState | null> {
	const guild = await requireOnboarding(guildId);
	const row = await onboarding.getMember(guildId, userId);
	if (row && Object.keys(progress).length > 0) await onboarding.updateMember(row, progress);
	return await announceState(guild, userId);
}

/** Whatever waited for the rules. The acceptance is stored by now, so a failure must not look like one of it. */
async function releaseMember(member: GuildMember): Promise<void> {
	const {guildId, userId} = member;
	try {
		await onboarding.due.schedule(guildId, userId, Date.now() + SOVERIX_ONBOARDING_WELCOME_FALLBACK_MS);
		if (await autoRoles.getMember(guildId, userId)) await wakeSoverixAutoRole(guildId, userId);
		await onSoverixHomeMemberJoined(member);
	} catch (error) {
		Logger.error(
			{error, guildId: guildId.toString(), userId: userId.toString()},
			'Failed to go on with a member who accepted the rules',
		);
	}
}

export async function acceptSoverixRules(member: GuildMember, version: number): Promise<SoverixOnboardingState | null> {
	const {guildId, userId} = member;
	const guild = await requireOnboarding(guildId);
	if (!hasSoverixRules(guild)) throw onboardingNotAvailableError();
	if (version !== guild.rules_version) throw rulesChangedError({version: guild.rules_version});
	const row = await onboarding.getMember(guildId, userId);
	if (row && row.rules_accepted_at === null) {
		await onboarding.updateMember(row, {rules_version: version, rules_accepted_at: new Date()});
		await releaseMember(member);
	}
	return await announceState(guild, userId);
}

/** Queues the welcome message, once for a membership. */
export async function welcomeSoverixMember(member: GuildMember, row: SoverixOnboardingMemberRow): Promise<void> {
	if (await onboarding.takeWelcome(row)) await queueSoverixWelcome(member);
}

/** The member reached the end, or skips the rest. The rules cannot be skipped. */
export async function finishSoverixOnboarding(member: GuildMember): Promise<SoverixOnboardingState | null> {
	const {guildId, userId} = member;
	const guild = await requireOnboarding(guildId);
	const row = await onboarding.getMember(guildId, userId);
	if (isSoverixRulesPendingIn(row, rulesSinceOf(guild))) throw rulesRequiredError();
	if (row && row.finished_at === null) {
		await onboarding.updateMember(row, {finished_at: new Date(), step: null});
		await welcomeSoverixMember(member, row);
	}
	return await announceState(guild, userId);
}

// Roles

export interface SoverixOnboardingRoleDeps {
	guildService: Pick<GuildService, 'selfAssignableRoles'>;
	requestCache: RequestCache;
}

const findRoleSection = (guild: Guild, roleId: RoleID) =>
	guild.selfAssignableRoleSections.find((section) => section.roles.some((role) => role.roleId === roleId));

/** The same check as when the role is given. */
async function passesVerification(guild: Guild, member: GuildMember): Promise<boolean> {
	const user = await getUserRepository().findUniqueAssert(member.userId);
	try {
		checkGuildVerificationWithGuildModel({user, guild, member});
		return true;
	} catch (error) {
		if (error instanceof FluxerError) return false;
		throw error;
	}
}

async function changeWaitingRoles(
	{guildId, userId}: GuildMember,
	change: (waiting: ReadonlyArray<RoleID>) => Array<RoleID>,
): Promise<void> {
	for (let attempt = 0; attempt < WAITING_WRITE_ATTEMPTS; attempt++) {
		const row = await onboarding.getMember(guildId, userId);
		if (!row) return;
		const waiting = readSoverixWaitingRoles(row);
		const next = change(waiting);
		if (next.length === waiting.length && next.every((id) => waiting.includes(id))) return;
		if (await onboarding.setWaitingRoles(row, next)) return;
	}
	throw new Error('The waiting roles of a member kept changing');
}

/** Looks at the member again when their account can pass. */
export async function scheduleSoverixWaitingRoles(guild: Guild, member: GuildMember): Promise<void> {
	const user = await getUserRepository().findUniqueAssert(member.userId);
	const at = soverixVerificationRetryAt(guild, member, user) ?? Date.now();
	await onboarding.due.schedule(guild.id, member.userId, at);
}

/**
 * Goes through the self-assignable roles, with every check they have. A new member often does not pass the
 * verification level yet. Then the choice is kept, and the worker gives the role when they do, with the same checks.
 */
export async function pickSoverixOnboardingRole(
	{guildService, requestCache}: SoverixOnboardingRoleDeps,
	member: GuildMember,
	roleId: RoleID,
): Promise<SoverixOnboardingRoleResponse> {
	const {guildId, userId} = member;
	const settings = await requireOnboarding(guildId);
	const guild = await getGuildRepository().findUnique(guildId);
	const section = guild && findRoleSection(guild, roleId);
	const offered = guild && guildOffersSelfAssignableRoles(guild.features) && (await areSoverixSelfAssignableRolesOn());
	if (!section || !offered || !canUseSelfAssignableRoleSection(section.requiredRoleIds, member.roleIds)) {
		throw onboardingRoleUnavailableError();
	}
	const sectionRoleIds = section.roles.map((role) => role.roleId);
	const hasRow = (await onboarding.getMember(guildId, userId)) !== null;
	if (!hasRow || (await passesVerification(guild, member))) {
		await guildService.selfAssignableRoles.addRoleToSelf({userId, guildId, roleId, requestCache});
		await changeWaitingRoles(member, (waiting) =>
			waiting.filter((id) => id !== roleId && (section.maxRoles !== 1 || !sectionRoleIds.includes(id))),
		);
		return {result: 'given', state: await announceState(settings, userId)};
	}
	await changeWaitingRoles(member, (waiting) => {
		const pick = evaluateSelfAssignableRolePick({
			sectionRoleIds,
			maxRoles: section.maxRoles,
			roleId,
			hasRole: (id) => member.roleIds.has(id) || waiting.includes(id),
		});
		if (!pick.allowed) throw onboardingRoleLimitError({max_roles: pick.maxRoles});
		return [...waiting.filter((id) => id !== roleId && !pick.replacedRoleIds.includes(id)), roleId];
	});
	await scheduleSoverixWaitingRoles(guild, member);
	return {result: 'waiting', state: await announceState(settings, userId)};
}

export async function dropSoverixOnboardingRole(
	{guildService, requestCache}: SoverixOnboardingRoleDeps,
	member: GuildMember,
	roleId: RoleID,
): Promise<SoverixOnboardingRoleResponse> {
	const {guildId, userId} = member;
	const settings = await requireOnboarding(guildId);
	const guild = await getGuildRepository().findUnique(guildId);
	if (!guild || !findRoleSection(guild, roleId)) throw onboardingRoleUnavailableError();
	await changeWaitingRoles(member, (waiting) => waiting.filter((id) => id !== roleId));
	if (member.roleIds.has(roleId)) {
		await guildService.selfAssignableRoles.removeRoleFromSelf({userId, guildId, roleId, requestCache});
	}
	return {result: 'removed', state: await announceState(settings, userId)};
}

/** For the worker. Gives what waits, or looks again when the account can pass. */
export async function giveSoverixWaitingRoles(deps: SoverixOnboardingRoleDeps, member: GuildMember): Promise<number> {
	const {guildId, userId} = member;
	const row = await onboarding.getMember(guildId, userId);
	const waiting = row ? readSoverixWaitingRoles(row) : [];
	if (waiting.length === 0) return 0;
	const guild = await getGuildRepository().findUnique(guildId);
	if (!guild) return 0;
	const timeoutEnd = member.communicationDisabledUntil?.getTime() ?? 0;
	if (timeoutEnd > Date.now()) {
		await onboarding.due.schedule(guildId, userId, timeoutEnd);
		return 0;
	}
	if (!(await passesVerification(guild, member))) {
		await scheduleSoverixWaitingRoles(guild, member);
		return 0;
	}
	let given = 0;
	for (const roleId of waiting) {
		// The community may have changed its roles since. Then the choice is void, and must not become a permission.
		if (guildOffersSelfAssignableRoles(guild.features) && findRoleSection(guild, roleId)) {
			try {
				await deps.guildService.selfAssignableRoles.addRoleToSelf({
					userId,
					guildId,
					roleId,
					requestCache: deps.requestCache,
				});
				given += 1;
			} catch (error) {
				if (!(error instanceof FluxerError)) throw error;
				Logger.info(
					{code: error.code, guildId: guildId.toString(), userId: userId.toString()},
					'A role picked in the onboarding cannot be given any more',
				);
			}
		}
		await changeWaitingRoles(member, (ids) => ids.filter((id) => id !== roleId));
	}
	const settings = await onboarding.getGuild(guildId);
	if (settings) await announceState(settings, userId);
	return given;
}

/** For the data export: one entry for every community. */
export async function exportSoverixOnboarding(userId: UserID): Promise<Array<Record<string, unknown>>> {
	const guilds = await getGuildRepository().listUserGuilds(userId);
	const rows = await Promise.all(guilds.map(({id}) => onboarding.getMember(id, userId)));
	return rows
		.filter((row) => row !== null)
		.map((row) => ({
			guild_id: row.guild_id.toString(),
			started_at: row.created_at.toISOString(),
			finished_at: row.finished_at?.toISOString() ?? null,
			rules_accepted_at: row.rules_accepted_at?.toISOString() ?? null,
			rules_version: row.rules_version,
			waiting_role_ids: readSoverixWaitingRoles(row).map(String),
		}));
}
