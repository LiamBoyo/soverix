// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID, createUserID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import {getGuildRepository, getUserCacheService, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {enqueueSoverixGuildTagSync} from '@app/api/soverix_guild_tags/SoverixGuildTagHooks';
import {soverixGuildTagRepository as tags} from '@app/api/soverix_guild_tags/SoverixGuildTagRepository';
import {serializeSoverixGuildTag} from '@app/api/soverix_guild_tags/SoverixGuildTagSnapshot';
import type {SoverixGuildTagRow} from '@app/api/soverix_guild_tags/SoverixGuildTagTables';
import {propagateUserUpdate} from '@app/api/user/services/PartialUserChangePropagation';
import {mapWithConcurrency} from '@app/api/utils/ConcurrencyUtils';
import {isSoverixGuildTagBadge} from '@fluxer/constants/src/SoverixGuildTagConstants';
import type {SoverixGuildTagPartial} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';
import {z} from 'zod';

const WEARERS_PER_JOB = 100;
const WEARER_CONCURRENCY = 4;
const SYNC_ATTEMPTS = 3;

export function activeSoverixGuildTag(row: SoverixGuildTagRow | null): SoverixGuildTagPartial | null {
	if (!row?.enabled || row.staff_disabled_at || !isSoverixGuildTagBadge(row.badge)) return null;
	return {guild_id: row.guild_id.toString(), tag: row.tag, badge: row.badge, color: row.color};
}

async function resolveSnapshot(userId: UserID): Promise<string | null> {
	const selection = await tags.getSelection(userId);
	if (!selection) return null;
	const guildId = selection.guild_id;
	const [enabled, row, member] = await Promise.all([
		tags.isEnabled(),
		tags.getTag(guildId),
		getGuildRepository().getMember(guildId, userId),
	]);
	if (!member || !row) {
		await tags.clearSelection(userId, guildId);
		return null;
	}
	const active = enabled ? activeSoverixGuildTag(row) : null;
	return active ? serializeSoverixGuildTag(active) : null;
}

/**
 * Makes users.soverix_guild_tag match the selection, the membership, the guild's tag and the instance switch.
 * Every change goes through here, so a late or repeated call is always safe.
 */
export async function syncSoverixGuildTagForUser(userId: UserID): Promise<void> {
	const users = getUserRepository();
	for (let attempt = 0; attempt < SYNC_ATTEMPTS; attempt++) {
		const user = await users.findUnique(userId);
		if (!user) return;
		const next = await resolveSnapshot(userId);
		if (user.soverixGuildTag === next) return;
		const updated = await users.patchUpsert(userId, {soverix_guild_tag: next}, user.toRow());
		await propagateUserUpdate(
			{
				userCacheService: getUserCacheService(),
				gatewayService: getGatewayService(),
				userRepository: users,
				guildRepository: getGuildRepository(),
			},
			user,
			updated,
		);
	}
}

const Snowflake = z.string().regex(/^\d{1,20}$/u);
const SyncPayload = z.union([
	z.object({userId: Snowflake}),
	z.object({guildId: Snowflake, after: Snowflake.optional()}),
	z.object({all: z.literal(true)}),
]);
export type SoverixGuildTagSyncPayload = z.infer<typeof SyncPayload>;

async function syncWearers(guildId: GuildID, after: UserID | null): Promise<void> {
	const wearers = await tags.listWearers(guildId, WEARERS_PER_JOB, after);
	await mapWithConcurrency(wearers, WEARER_CONCURRENCY, async (userId) => {
		const selection = await tags.getSelection(userId);
		if (selection?.guild_id !== guildId) await tags.removeWearer(guildId, userId);
		await syncSoverixGuildTagForUser(userId);
	});
	if (wearers.length === WEARERS_PER_JOB) {
		await enqueueSoverixGuildTagSync({guildId: guildId.toString(), after: wearers.at(-1)!.toString()});
	}
}

export const soverixGuildTagSyncTask: WorkerTaskHandler = async (payload) => {
	const job = SyncPayload.parse(payload);
	if ('userId' in job) {
		await syncSoverixGuildTagForUser(createUserID(BigInt(job.userId)));
	} else if ('guildId' in job) {
		await syncWearers(createGuildID(BigInt(job.guildId)), job.after ? createUserID(BigInt(job.after)) : null);
	} else {
		for (const guildId of await tags.listTaggedGuildIds()) {
			await enqueueSoverixGuildTagSync({guildId: guildId.toString()});
		}
	}
};
