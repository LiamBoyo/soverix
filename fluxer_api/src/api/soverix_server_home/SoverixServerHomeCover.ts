// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import {stripAnimationPrefix} from '@app/api/infrastructure/AssetEntitlementUtils';
import type {PreparedAssetUpload} from '@app/api/infrastructure/EntityAssetService';
import {assetReferenceUrl} from '@app/api/instance/InstanceAssetReferences';
import {Logger} from '@app/api/Logger';
import {getSnowflakeService} from '@app/api/middleware/ServiceRegistry';
import {
	getAssetDeletionQueue,
	getEntityAssetService,
	getGuildAuditLogService,
	getGuildRepository,
} from '@app/api/middleware/ServiceSingletons';
import {homeCoverUnusableError} from '@app/api/soverix_server_home/SoverixServerHomeErrors';
import {
	soverixServerHomeRepository as homes,
	type SoverixHomeCoverRow,
} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {
	SOVERIX_HOME_AUDIT_KEYS,
	SOVERIX_HOME_COVER_FORMATS,
	SOVERIX_HOME_COVER_MAX_BYTES,
	SOVERIX_HOME_COVER_MIN_WIDTH,
} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {InputValidationError} from '@fluxer/errors/src/domains/core/InputValidationError';
import {UnknownGuildError} from '@fluxer/errors/src/domains/guild/UnknownGuildError';
import type {SoverixHomeCover} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';

/*
 * The image only for the home page. It is uploaded like the banner of a community and has the same storage prefix
 * (banners/<id>/<hash>), so the media proxy needs no change. The id is new for every upload: an image that was replaced
 * is removed later by a worker, and must not take a new upload of the same file with it.
 */

type WithLock = <T>(fn: () => Promise<T>) => Promise<T>;

const storageKey = ({cover_id: id, hash}: SoverixHomeCoverRow) => `banners/${id}/${stripAnimationPrefix(hash)}`;

const toCover = (row: SoverixHomeCoverRow | null): SoverixHomeCover | null =>
	row && {id: row.cover_id.toString(), hash: row.hash};

export async function getSoverixHomeCover(guildId: GuildID): Promise<SoverixHomeCover | null> {
	return toCover(await homes.getCover(guildId));
}

/** The row is gone or replaced by now, so a failure must not undo the change. It only leaves a file behind. */
async function releaseImage(row: SoverixHomeCoverRow, reason: string): Promise<void> {
	const s3Key = storageKey(row);
	try {
		await getAssetDeletionQueue().queueDeletion({
			s3Key,
			cdnUrl: assetReferenceUrl(s3Key, Config.endpoints.media),
			reason,
		});
	} catch (error) {
		Logger.error({error, s3Key}, 'Could not queue the cover of a server home for deletion');
	}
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

async function upload(guildId: GuildID, coverId: bigint, base64Image: string): Promise<PreparedAssetUpload> {
	if (Buffer.byteLength(base64Image, 'base64') > SOVERIX_HOME_COVER_MAX_BYTES) throw homeCoverUnusableError();
	try {
		return await getEntityAssetService().prepareAssetUpload({
			assetType: 'banner',
			entityType: 'guild',
			entityId: coverId,
			guildId,
			previousHash: null,
			base64Image,
			errorPath: 'image',
		});
	} catch (error) {
		throw error instanceof InputValidationError ? homeCoverUnusableError() : error;
	}
}

/** `image`: base64. Only the write takes the lock of the guild: the upload can outlast it. */
export async function setSoverixHomeCover(
	guildId: GuildID,
	userId: UserID,
	image: string,
	withLock: WithLock,
): Promise<void> {
	const coverId = await getSnowflakeService().generate();
	const prepared = await upload(guildId, coverId, image);
	const {newHash: hash, format, width} = prepared;
	let stored = false;
	try {
		if (!hash || !SOVERIX_HOME_COVER_FORMATS.includes(format ?? '') || (width ?? 0) < SOVERIX_HOME_COVER_MIN_WIDTH) {
			throw homeCoverUnusableError();
		}
		await withLock(async () => {
			// The community can be deleted during the upload. Nothing would remove the image then.
			if (!(await getGuildRepository().findUnique(guildId))) throw new UnknownGuildError();
			const before = await homes.getCover(guildId);
			const after = {guild_id: guildId, cover_id: coverId, hash, uploaded_at: new Date()};
			await homes.upsertCover(after);
			stored = true;
			if (before) await releaseImage(before, 'soverix_home_cover_replaced');
			await recordChange(guildId, userId, before, after);
		});
	} catch (error) {
		if (!stored) await getEntityAssetService().rollbackAssetUpload(prepared);
		throw error;
	}
}

/** Call it under the update lock of the guild. Returns what was removed. */
export async function removeSoverixHomeCover(guildId: GuildID, reason: string): Promise<SoverixHomeCoverRow | null> {
	const row = await homes.getCover(guildId);
	if (!row) return null;
	await homes.deleteCover(guildId);
	await releaseImage(row, reason);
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
			image_url: `${assetReferenceUrl(storageKey(row), Config.endpoints.media)}.webp?size=640`,
			uploaded_at: row.uploaded_at.toISOString(),
		}));
}
