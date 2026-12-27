// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import {
	soverixCaseRepository as caseLog,
	type SoverixCaseGuildRow,
	soverixCaseQuote,
	soverixCaseSettings,
} from '@app/api/soverix_automation/SoverixCaseRepository';
import {clearSoverixWarnings} from '@app/api/soverix_automation/SoverixWordFilterWarnings';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';
import {ms} from 'itty-time';

/* How long cases live, and what an account takes with it. */

const BATCH = 200;
/** Per community and run. The next run goes on. */
const MAX_BATCHES = 10;

/** Cases from before this are over, whether the worker has deleted them yet or not. */
export const soverixCaseCutoff = (retentionDays: number) => new Date(Date.now() - retentionDays * ms('1 day'));

/** Returns how many it deleted. */
async function purgeGuild(row: SoverixCaseGuildRow): Promise<number> {
	const guildId = row.guild_id;
	const cutoff = soverixCaseCutoff(soverixCaseSettings(row).retention_days);
	let deleted = 0;
	for (let batch = 0; batch < MAX_BATCHES; batch++) {
		const cases = await caseLog.listOldest(guildId, BATCH);
		const over = row.deleted ? cases : cases.filter(({created_at}) => created_at < cutoff);
		await caseLog.delete(over);
		deleted += over.length;
		if (over.length < BATCH) {
			if (row.deleted) await caseLog.deleteGuild(guildId);
			break;
		}
	}
	return deleted;
}

/** Runs when the case log is turned off too: what is kept must still end. */
export async function purgeSoverixCases(): Promise<number> {
	let deleted = 0;
	for (const row of await caseLog.listGuilds()) {
		try {
			deleted += await purgeGuild(row);
		} catch (error) {
			Logger.error({error, guildId: row.guild_id.toString()}, 'Could not delete the old cases of a community');
		}
	}
	return deleted;
}

export const soverixCasePurgeTask: WorkerTaskHandler = async () => {
	const deleted = await purgeSoverixCases();
	if (deleted > 0) Logger.info({deleted}, 'Deleted old cases');
};

/**
 * The account is deleted, with the cases about it. Leaving a community deletes nothing: that would be a way to get rid
 * of them.
 */
export async function deleteSoverixCaseData(userId: UserID): Promise<void> {
	const guilds = new Set((await caseLog.listAbout(userId)).map(({guild_id}) => guild_id));
	for (const guildId of guilds) await clearSoverixWarnings(guildId, userId);
	await caseLog.deleteUser(userId);
}

/** For the data export: the cases about somebody, notes included. Not who wrote them, that is the data of others. */
export async function exportSoverixCases(userId: UserID): Promise<Array<Record<string, unknown>>> {
	const rows = await caseLog.listAbout(userId);
	rows.sort((a, b) => a.created_at.getTime() - b.created_at.getTime());
	return rows.map((row) => ({
		guild_id: row.guild_id.toString(),
		number: row.case_number,
		kind: row.kind,
		source: row.source,
		rule: row.rule,
		channel_id: row.channel_id?.toString() ?? null,
		message_id: row.message_id?.toString() ?? null,
		quote: soverixCaseQuote(row),
		text: row.text,
		amount: row.amount,
		until: row.until?.toISOString() ?? null,
		created_at: row.created_at.toISOString(),
		edited_at: row.edited_at?.toISOString() ?? null,
		voided_at: row.voided_at?.toISOString() ?? null,
	}));
}
