// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import {assetReferenceUrl} from '@app/api/instance/InstanceAssetReferences';
import {getGuildAuditLogService, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {
	releaseSoverixBannerImage,
	soverixBannerImageKey,
	storeSoverixBannerImage,
} from '@app/api/soverix_server_home/SoverixBannerImages';
import {homeCoverUnusableError} from '@app/api/soverix_server_home/SoverixServerHomeErrors';
import {
	soverixServerHomeRepository as homes,
	type SoverixHomeCoverRow,
} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {SOVERIX_HOME_AUDIT_KEYS} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {UnknownGuildError} from '@fluxer/errors/src/domains/guild/UnknownGuildError';
import type {SoverixHomeCover} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';

/* The image only for the home page, see SoverixBannerImages. */

type WithLock = <T>(fn: () => Promise<T>) => Promise<T>;

const imageOf = (row: SoverixHomeCoverRow) => ({id: row.cover_id, hash: row.hash});

const toCover = (row: SoverixHomeCoverRow | null): SoverixHomeCover | null =>
	row && {id: row.cover_id.toString(), hash: row.hash};

export async function getSoverixHomeCover(guildId: GuildID): Promise<SoverixHomeCover | null> {
	return toCover(await homes.getCover(guildId));
}

async function recordChange(
	guildId: GuildID,
	userId: UserID,
	before: SoverixHomeCoverRow | null,
	after: SoverixHomeCoverRow | null,
): Promise<void> {
	const auditLog = getGuildAuditLogService();
	const snapshot = (row: SoverixHomeCoverRow | null) => ({
		[SOVERIX_HOME_AUDIT_KEYS.cover]: row && `${row.cover_id}/${row.hash}`,
	});
	const changes = auditLog.computeChanges(snapshot(before), snapshot(after));
	if (!changes?.length) return;
	await auditLog.record({guildId, userId, action: AuditLogActionType.GUILD_UPDATE, targetId: guildId, changes});
}

/** `image`: base64. Only the write takes the lock of the guild: the upload can outlast it. */
export async function setSoverixHomeCover(
	guildId: GuildID,
	userId: UserID,
	image: string,
	withLock: WithLock,
): Promise<void> {
	await storeSoverixBannerImage({guildId, image, unusable: homeCoverUnusableError}, async ({id, hash}, stored) => {
		await withLock(async () => {
			// The community can be deleted during the upload. Nothing would remove the image then.
			if (!(await getGuildRepository().findUnique(guildId))) throw new UnknownGuildError();
			const before = await homes.getCover(guildId);
			const after = {guild_id: guildId, cover_id: id, hash, uploaded_at: new Date()};
			await homes.upsertCover(after);
			stored();
			if (before) await releaseSoverixBannerImage(imageOf(before), 'soverix_home_cover_replaced');
			await recordChange(guildId, userId, before, after);
		});
	});
}

/** Call it under the update lock of the guild. Returns what was removed. */
export async function removeSoverixHomeCover(guildId: GuildID, reason: string): Promise<SoverixHomeCoverRow | null> {
	const row = await homes.getCover(guildId);
	if (!row) return null;
	await homes.deleteCover(guildId);
	await releaseSoverixBannerImage(imageOf(row), reason);
	return row;
}

/** Call it under the update lock of the guild. */
export async function removeOwnSoverixHomeCover(guildId: GuildID, userId: UserID): Promise<void> {
	const row = await removeSoverixHomeCover(guildId, 'soverix_home_cover_removed');
	if (row) await recordChange(guildId, userId, row, null);
}

export interface SoverixHomeAdminCover {
	guild_id: string;
	guild_name: string | null;
	image_url: string;
	uploaded_at: string;
}

/** For staff, the newest first. */
export async function listSoverixHomeCovers(): Promise<Array<SoverixHomeAdminCover>> {
	const rows = await homes.listCovers();
	const guilds = await getGuildRepository().listGuilds(rows.map((row) => row.guild_id));
	const names = new Map(guilds.map(({id, name}) => [id, name]));
	return rows
		.sort((a, b) => b.uploaded_at.getTime() - a.uploaded_at.getTime())
		.map((row) => ({
			guild_id: row.guild_id.toString(),
			guild_name: names.get(row.guild_id) ?? null,
			image_url: `${assetReferenceUrl(soverixBannerImageKey(imageOf(row)), Config.endpoints.media)}.webp?size=640`,
			uploaded_at: row.uploaded_at.toISOString(),
		}));
}
