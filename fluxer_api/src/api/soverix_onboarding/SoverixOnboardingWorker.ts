// SPDX-License-Identifier: AGPL-3.0-or-later

import {randomUUID} from 'node:crypto';
import type {GuildID, UserID} from '@app/api/BrandedTypes';
import type {GuildService} from '@app/api/guild/services/GuildService';
import {createRequestCache} from '@app/api/middleware/RequestCacheMiddleware';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {isSoverixRulesPendingIn} from '@app/api/soverix_onboarding/SoverixOnboardingGate';
import {soverixOnboardingRepository as onboarding} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';
import {hasSoverixRules} from '@app/api/soverix_onboarding/SoverixOnboardingSections';
import {giveSoverixWaitingRoles, welcomeSoverixMember} from '@app/api/soverix_onboarding/SoverixOnboardingService';
import {mapWithConcurrency} from '@app/api/utils/ConcurrencyUtils';
import {SOVERIX_ONBOARDING_WELCOME_FALLBACK_MS} from '@fluxer/constants/src/SoverixOnboardingConstants';
import {UserFlags} from '@fluxer/constants/src/UserConstants';
import type {LoggerInterface} from '@fluxer/logger/src/LoggerInterface';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';

/*
 * The worker cron soverixOnboardingTick runs while anything is due. It gives the roles that waited for the verification
 * level, and welcomes whoever left the onboarding before its end. Every condition is read again here.
 */

const BATCH = 50;
const CONCURRENCY = 4;
const LOCK_KEY = 'svx:onb:lock';
const LOCK_TTL_SECONDS = 120;
const ERROR_RETRY_MS = 60_000;
const GONE_FLAGS = UserFlags.DELETED | UserFlags.SELF_DELETED;

export interface SoverixOnboardingWorkerDeps {
	guildService: Pick<GuildService, 'selfAssignableRoles'>;
	logger: LoggerInterface;
}

async function handleMember(deps: SoverixOnboardingWorkerDeps, guildId: GuildID, userId: UserID): Promise<void> {
	const row = await onboarding.getMember(guildId, userId);
	if (!row) return;
	const [member, user] = await Promise.all([
		getGuildRepository().getMember(guildId, userId),
		getUserRepository().findUnique(userId),
	]);
	if (!member || !user || (user.flags & GONE_FLAGS) !== 0n) return;
	const guild = await onboarding.getGuild(guildId);
	const pending = isSoverixRulesPendingIn(row, guild && hasSoverixRules(guild) ? guild.rules_since : null);
	const since = (row.rules_accepted_at ?? row.created_at).getTime();
	if (!row.welcomed && !pending && Date.now() >= since + SOVERIX_ONBOARDING_WELCOME_FALLBACK_MS) {
		await welcomeSoverixMember(member, row);
	}
	await giveSoverixWaitingRoles({guildService: deps.guildService, requestCache: createRequestCache()}, member);
}

/** Returns how many members it looked at. */
export async function runSoverixOnboardingTick(deps: SoverixOnboardingWorkerDeps): Promise<number> {
	// Turned off, everything stays as it is and goes on when it is turned on again.
	if (!(await onboarding.isEnabled())) return 0;
	const kv = getKVClient();
	const token = randomUUID();
	if (!(await kv.acquireLock(LOCK_KEY, token, LOCK_TTL_SECONDS))) return 0;
	try {
		const due = await onboarding.due.listDue(BATCH);
		const members = new Map(due.map((row) => [`${row.guild_id}:${row.user_id}`, row]));
		await mapWithConcurrency([...members.values()], CONCURRENCY, async ({guild_id: guildId, user_id: userId}) => {
			try {
				await handleMember(deps, guildId, userId);
			} catch (error) {
				deps.logger.warn(
					{error, guildId: guildId.toString(), userId: userId.toString()},
					'Could not go on with the onboarding of a member',
				);
				await onboarding.due.schedule(guildId, userId, Date.now() + ERROR_RETRY_MS);
			}
		});
		await onboarding.due.removeDue(due);
		return members.size;
	} finally {
		await kv.releaseLock(LOCK_KEY, token);
	}
}

/** For the cron: a tick with nothing due is not even started. */
export async function hasSoverixOnboardingWork(): Promise<boolean> {
	return (await onboarding.isEnabled()) && (await onboarding.due.hasDue());
}

export const soverixOnboardingTickTask: WorkerTaskHandler = async (_payload, helpers) => {
	const {getWorkerDependencies} = await import('@app/api/worker/WorkerContext');
	await runSoverixOnboardingTick({guildService: getWorkerDependencies().guildService, logger: helpers.logger});
};
