// SPDX-License-Identifier: AGPL-3.0-or-later

import {randomUUID} from 'node:crypto';
import {createUserID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {getGuildAuditLogService, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {recordSoverixCase} from '@app/api/soverix_automation/SoverixCaseHooks';
import {mapUserToPartialResponse} from '@app/api/user/UserMappers';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {
	SOVERIX_WORD_FILTER_AUDIT_KEYS as AUDIT_KEYS,
	SOVERIX_WORD_FILTER_WARNINGS_PAGE_SIZE as PAGE_SIZE,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {
	SoverixWordFilterEscalation,
	SoverixWordFilterMemberWarnings,
	SoverixWordFilterWarningsPage,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {ms, seconds} from 'itty-time';

/*
 * Warnings live only in Valkey, and hold no text. Every warning counts for the window of the community from the moment
 * it was given, on its own.
 * svx:wf:warn:<guild>:<user>: the warnings of one member. svx:wf:warned:<guild>: the members with a warning, by the
 * time of their last one, so the list never has to look for keys. Both end with the last warning in them.
 */

const RESCALE_CHUNK = 100;

const warningsKey = (guildId: GuildID, userId: UserID) => `svx:wf:warn:${guildId}:${userId}`;
const indexKey = (guildId: GuildID) => `svx:wf:warned:${guildId}`;
/** Whatever is as old as this, or older, has ended. */
const endedAt = (hours: number) => Date.now() - hours * ms('1 hour');

/** The times of the warnings that still count, the oldest first. */
async function activeTimes(guildId: GuildID, userId: UserID, hours: number): Promise<Array<number>> {
	const warnings = await getKVClient().zrangebyscore(warningsKey(guildId, userId), endedAt(hours) + 1, '+inf');
	return warnings.map((warning) => Number(warning.split(':')[0]));
}

async function dropEnded(key: string, before: number): Promise<void> {
	const kv = getKVClient();
	const ended = await kv.zrangebyscore(key, '-inf', before);
	if (ended.length > 0) await kv.zrem(key, ...ended);
}

/** Returns the warnings that count, with this one. `id`: for removeSoverixWarning. */
export async function addSoverixWarning(
	guildId: GuildID,
	userId: UserID,
	hours: number,
	id: string = randomUUID(),
): Promise<number> {
	const kv = getKVClient();
	const key = warningsKey(guildId, userId);
	const index = indexKey(guildId);
	const now = Date.now();
	const ttl = hours * seconds('1 hour');
	await dropEnded(key, endedAt(hours));
	await kv.zadd(key, now, `${now}:${id}`);
	await kv.expire(key, ttl);
	const count = await kv.zcard(key);
	await dropEnded(index, endedAt(hours));
	await kv.zadd(index, now, userId.toString());
	await kv.expire(index, ttl);
	return count;
}

export async function clearSoverixWarnings(guildId: GuildID, userId: UserID): Promise<void> {
	const kv = getKVClient();
	await kv.del(warningsKey(guildId, userId));
	await kv.zrem(indexKey(guildId), userId.toString());
}

/** Takes one warning back. False when it does not count any more: it ended, or it was cleared. */
export async function removeSoverixWarning(
	guildId: GuildID,
	userId: UserID,
	id: string,
	{hours}: Pick<SoverixWordFilterEscalation, 'hours'>,
): Promise<boolean> {
	const kv = getKVClient();
	const key = warningsKey(guildId, userId);
	const warnings = await kv.zrangebyscore(key, endedAt(hours) + 1, '+inf');
	const warning = warnings.find((entry) => entry.slice(entry.indexOf(':') + 1) === id);
	if (!warning || (await kv.zrem(key, warning)) === 0) return false;
	const last = (await activeTimes(guildId, userId, hours)).at(-1);
	if (last === undefined) await kv.zrem(indexKey(guildId), userId.toString());
	else await kv.zadd(indexKey(guildId), last, userId.toString());
	return true;
}

function describe(times: ReadonlyArray<number>, hours: number): SoverixWordFilterMemberWarnings {
	const iso = (time: number | undefined, after = 0) =>
		time === undefined ? null : new Date(time + after).toISOString();
	const window = hours * ms('1 hour');
	return {
		count: times.length,
		last_at: iso(times.at(-1)),
		next_expires_at: iso(times[0], window),
		expires_at: iso(times.at(-1), window),
	};
}

export async function getSoverixMemberWarnings(
	guildId: GuildID,
	userId: UserID,
	{hours}: SoverixWordFilterEscalation,
): Promise<SoverixWordFilterMemberWarnings> {
	return describe(await activeTimes(guildId, userId, hours), hours);
}

/** The latest warning first. A page after the last one is the last one. */
export async function listSoverixWarnings(
	guildId: GuildID,
	page: number,
	{enabled, warnings: limit, hours}: SoverixWordFilterEscalation,
): Promise<SoverixWordFilterWarningsPage> {
	const warned = (await getKVClient().zrangebyscore(indexKey(guildId), endedAt(hours) + 1, '+inf')).reverse();
	const pages = Math.max(1, Math.ceil(warned.length / PAGE_SIZE));
	const shown = Math.min(page, pages);
	const ids = warned.slice((shown - 1) * PAGE_SIZE, shown * PAGE_SIZE).map((id) => createUserID(BigInt(id)));
	const [users, times] = await Promise.all([
		ids.length > 0 ? getUserRepository().listUsers(ids) : [],
		Promise.all(ids.map((id) => activeTimes(guildId, id, hours))),
	]);
	const members = ids.flatMap((id, index) => {
		const user = users.find((candidate) => candidate.id === id);
		// Cleared between the two reads.
		if (times[index]!.length === 0) return [];
		return [
			{
				user_id: id.toString(),
				user: user ? mapUserToPartialResponse(user) : null,
				...describe(times[index]!, hours),
			},
		];
	});
	return {total: warned.length, page: shown, pages, limit: enabled ? limit : null, members};
}

/** A moderator clears the warnings of a member. A timeout that is running stays. Returns how many there were. */
export async function resetSoverixWarnings(
	guildId: GuildID,
	moderatorId: UserID,
	userId: UserID,
	{hours}: SoverixWordFilterEscalation,
): Promise<number> {
	const {length: count} = await activeTimes(guildId, userId, hours);
	await clearSoverixWarnings(guildId, userId);
	if (count > 0) {
		await getGuildAuditLogService().record({
			guildId,
			userId: moderatorId,
			action: AuditLogActionType.MEMBER_UPDATE,
			targetId: userId,
			changes: [{key: AUDIT_KEYS.warnings, old_value: count, new_value: 0}],
		});
		await recordSoverixCase({
			guildId,
			kind: 'reset',
			source: 'moderator',
			userId,
			actorId: moderatorId,
			amount: count,
		});
	}
	return count;
}

/**
 * The community changed its window. Warnings that still count take the new one, from the moment they were given. One
 * that ended already never comes back.
 */
export async function rescaleSoverixWarnings(guildId: GuildID, from: number, to: number): Promise<void> {
	if (from === to) return;
	try {
		const kv = getKVClient();
		const index = indexKey(guildId);
		const ended = endedAt(Math.min(from, to));
		await dropEnded(index, ended);
		const warned = await kv.zrangebyscore(index, '-inf', '+inf');
		for (let start = 0; start < warned.length; start += RESCALE_CHUNK) {
			await Promise.all(
				warned.slice(start, start + RESCALE_CHUNK).map(async (id) => {
					const key = warningsKey(guildId, createUserID(BigInt(id)));
					await dropEnded(key, ended);
					const last = Number((await kv.zrangebyscore(key, '-inf', '+inf')).at(-1)?.split(':')[0]);
					if (last) await kv.expire(key, Math.max(1, Math.ceil((last - endedAt(to)) / 1000)));
				}),
			);
		}
		await kv.expire(index, to * seconds('1 hour'));
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Could not apply the new window to the warnings');
	}
}
