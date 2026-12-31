// SPDX-License-Identifier: AGPL-3.0-or-later

import {randomUUID} from 'node:crypto';
import type {GuildID, UserID} from '@app/api/BrandedTypes';
import type {GuildService} from '@app/api/guild/services/GuildService';
import {createRequestCache} from '@app/api/middleware/RequestCacheMiddleware';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {
	soverixApplicationRepository as applications,
	type SoverixApplicationRow,
} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {
	acceptSoverixApplication,
	isSoverixRejectionReadable,
} from '@app/api/soverix_applications/SoverixApplicationReview';
import {
	announceSoverixApplication,
	moveSoverixApplication,
	soverixReapplyAt,
} from '@app/api/soverix_applications/SoverixApplicationState';
import {mapWithConcurrency} from '@app/api/utils/ConcurrencyUtils';
import {SoverixApplicationErrorCodes} from '@fluxer/constants/src/SoverixApplicationConstants';
import {FluxerError} from '@fluxer/errors/src/FluxerError';
import type {LoggerInterface} from '@fluxer/logger/src/LoggerInterface';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';

/*
 * The worker cron soverixApplicationTick runs while anything is due, also with the applications turned off on the
 * instance: what people wrote about themselves goes away when it was promised. It also settles the open applications
 * of a community that stopped taking them.
 */

const BATCH = 50;
const CONCURRENCY = 4;
const LOCK_KEY = 'svx:app:tick-lock';
const LOCK_TTL_SECONDS = 120;
const ERROR_RETRY_MS = 60_000;

export interface SoverixApplicationWorkerDeps {
	guildService: GuildService;
	logger: LoggerInterface;
}

async function acceptLeftover(
	{guildService}: SoverixApplicationWorkerDeps,
	row: SoverixApplicationRow,
	decidedBy: UserID | null,
): Promise<void> {
	try {
		await acceptSoverixApplication({guildService, requestCache: createRequestCache()}, row, decidedBy);
	} catch (error) {
		const code = error instanceof FluxerError ? error.code : null;
		const gone =
			code === SoverixApplicationErrorCodes.APPLICANT_BANNED || code === SoverixApplicationErrorCodes.APPLICANT_GONE;
		if (!gone) throw error;
		await moveSoverixApplication(row, 'closed');
	}
}

async function handleApplication(deps: SoverixApplicationWorkerDeps, guildId: GuildID, userId: UserID): Promise<void> {
	const row = await applications.get(guildId, userId);
	if (!row) return;
	const settings = await applications.getGuild(guildId);
	if (row.status === 'open' && settings && !settings.enabled && settings.leftovers) {
		if (settings.leftovers === 'accept') await acceptLeftover(deps, row, settings.leftovers_by);
		else await moveSoverixApplication(row, 'closed', {}, 'closed');
		return;
	}
	// Of an earlier attempt or status. The one that counts has an entry of its own.
	if (row.until.getTime() > Date.now()) return;
	if (row.status === 'open') {
		await moveSoverixApplication(row, 'expired', {}, 'expired');
	} else if (row.status === 'approved') {
		await moveSoverixApplication(row, 'expired', {}, 'unused');
	} else if (row.status === 'rejected' && (soverixReapplyAt(row, settings) ?? 0) > Date.now()) {
		// Only that they were rejected, and when, until they can apply again.
		if (!isSoverixRejectionReadable(row)) await applications.deleteAnswers(row);
		const until = new Date(soverixReapplyAt(row, settings) ?? 0);
		await applications.change(row, {until, reason: null, reason_shared: false, decided_by: null});
	} else {
		await applications.delete(row);
		await announceSoverixApplication(guildId, userId);
	}
}

/** Returns how many applications it looked at. */
export async function runSoverixApplicationTick(deps: SoverixApplicationWorkerDeps): Promise<number> {
	const kv = getKVClient();
	const token = randomUUID();
	if (!(await kv.acquireLock(LOCK_KEY, token, LOCK_TTL_SECONDS))) return 0;
	try {
		const due = await applications.due.listDue(BATCH);
		const unique = new Map(due.map((row) => [`${row.guild_id}:${row.user_id}`, row]));
		await mapWithConcurrency([...unique.values()], CONCURRENCY, async ({guild_id: guildId, user_id: userId}) => {
			try {
				await handleApplication(deps, guildId, userId);
			} catch (error) {
				deps.logger.warn(
					{error, guildId: guildId.toString(), userId: userId.toString()},
					'Could not go on with an application',
				);
				await applications.due.schedule(guildId, userId, Date.now() + ERROR_RETRY_MS);
			}
		});
		await applications.due.removeDue(due);
		return unique.size;
	} finally {
		await kv.releaseLock(LOCK_KEY, token);
	}
}

/** For the cron: a tick with nothing due is not even started. */
export async function hasSoverixApplicationWork(): Promise<boolean> {
	return await applications.due.hasDue();
}

export const soverixApplicationTickTask: WorkerTaskHandler = async (_payload, helpers) => {
	const {getWorkerDependencies} = await import('@app/api/worker/WorkerContext');
	await runSoverixApplicationTick({guildService: getWorkerDependencies().guildService, logger: helpers.logger});
};
