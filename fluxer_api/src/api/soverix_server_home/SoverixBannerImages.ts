// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import {stripAnimationPrefix} from '@app/api/infrastructure/AssetEntitlementUtils';
import type {PreparedAssetUpload} from '@app/api/infrastructure/EntityAssetService';
import {assetReferenceUrl} from '@app/api/instance/InstanceAssetReferences';
import {Logger} from '@app/api/Logger';
import {getSnowflakeService} from '@app/api/middleware/ServiceRegistry';
import {getAssetDeletionQueue, getEntityAssetService} from '@app/api/middleware/ServiceSingletons';
import {
	SOVERIX_HOME_COVER_FORMATS,
	SOVERIX_HOME_COVER_MAX_BYTES,
	SOVERIX_HOME_COVER_MIN_WIDTH,
} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {InputValidationError} from '@fluxer/errors/src/domains/core/InputValidationError';

/*
 * Wide images of a community (the cover of its home page, the picture of its onboarding). They are uploaded like its
 * banner and have the same storage prefix (banners/<id>/<hash>), so the media proxy needs no change. The id is new for
 * every upload: an image that was replaced is removed later by a worker, and must not take a new upload of the same
 * file with it.
 */

export interface SoverixBannerImage {
	id: bigint;
	hash: string;
}

export const soverixBannerImageKey = ({id, hash}: SoverixBannerImage) => `banners/${id}/${stripAnimationPrefix(hash)}`;

/** The row is gone or replaced by now, so a failure must not undo the change. It only leaves a file behind. */
export async function releaseSoverixBannerImage(image: SoverixBannerImage, reason: string): Promise<void> {
	const s3Key = soverixBannerImageKey(image);
	try {
		await getAssetDeletionQueue().queueDeletion({
			s3Key,
			cdnUrl: assetReferenceUrl(s3Key, Config.endpoints.media),
			reason,
		});
	} catch (error) {
		Logger.error({error, s3Key}, 'Could not queue an image of a community for deletion');
	}
}

interface UploadParams {
	guildId: GuildID;
	/** base64 */
	image: string;
	/** The error for a wrong format, or an image that is too large or too narrow. */
	unusable: () => Error;
}

async function upload({guildId, image, unusable}: UploadParams, id: bigint): Promise<PreparedAssetUpload> {
	if (Buffer.byteLength(image, 'base64') > SOVERIX_HOME_COVER_MAX_BYTES) throw unusable();
	try {
		return await getEntityAssetService().prepareAssetUpload({
			assetType: 'banner',
			entityType: 'guild',
			entityId: id,
			guildId,
			previousHash: null,
			base64Image: image,
			errorPath: 'image',
		});
	} catch (error) {
		throw error instanceof InputValidationError ? unusable() : error;
	}
}

/** `save` writes the row and calls `stored` right after. If it fails before that, the uploaded file is removed. */
export async function storeSoverixBannerImage(
	params: UploadParams,
	save: (image: SoverixBannerImage, stored: () => void) => Promise<void>,
): Promise<void> {
	const id = await getSnowflakeService().generate();
	const prepared = await upload(params, id);
	const {newHash: hash, format, width} = prepared;
	let stored = false;
	try {
		if (!hash || !SOVERIX_HOME_COVER_FORMATS.includes(format ?? '') || (width ?? 0) < SOVERIX_HOME_COVER_MIN_WIDTH) {
			throw params.unusable();
		}
		await save({id, hash}, () => {
			stored = true;
		});
	} catch (error) {
		if (!stored) await getEntityAssetService().rollbackAssetUpload(prepared);
		throw error;
	}
}
