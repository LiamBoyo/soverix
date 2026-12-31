// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import {assetReferenceUrl} from '@app/api/instance/InstanceAssetReferences';
import {getGuildAuditLogService, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {onboardingImageUnusableError} from '@app/api/soverix_onboarding/SoverixOnboardingErrors';
import {
	soverixOnboardingRepository as onboarding,
	type SoverixOnboardingImageRow,
} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';
import {
	releaseSoverixBannerImage,
	soverixBannerImageKey,
	storeSoverixBannerImage,
} from '@app/api/soverix_server_home/SoverixBannerImages';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {SOVERIX_ONBOARDING_AUDIT_KEYS} from '@fluxer/constants/src/SoverixOnboardingConstants';
import {UnknownGuildError} from '@fluxer/errors/src/domains/guild/UnknownGuildError';
import type {SoverixOnboardingImage} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';

/* The picture of the introduction. Stored like the cover of a home page, with the same limits. */

const imageOf = (row: SoverixOnboardingImageRow) => ({id: row.image_id, hash: row.hash});

export async function getSoverixOnboardingImage(guildId: GuildID): Promise<SoverixOnboardingImage | null> {
	const row = await onboarding.getImage(guildId);
	return row && {id: row.image_id.toString(), hash: row.hash};
}

async function recordChange(guildId: GuildID, userId: UserID, after: SoverixOnboardingImageRow | null): Promise<void> {
	await getGuildAuditLogService().record({
		guildId,
		userId,
		action: AuditLogActionType.GUILD_UPDATE,
		targetId: guildId,
		changes: [{key: SOVERIX_ONBOARDING_AUDIT_KEYS.image, new_value: after !== null}],
	});
}

/** `image`: base64. Only the write takes the lock of the guild: the upload can outlast it. */
export async function setSoverixOnboardingImage(
	guildId: GuildID,
	userId: UserID,
	image: string,
	withLock: <T>(fn: () => Promise<T>) => Promise<T>,
): Promise<void> {
	await storeSoverixBannerImage(
		{guildId, image, unusable: onboardingImageUnusableError},
		async ({id, hash}, stored) => {
			await withLock(async () => {
				// The community can be deleted during the upload. Nothing would remove the image then.
				if (!(await getGuildRepository().findUnique(guildId))) throw new UnknownGuildError();
				const before = await onboarding.getImage(guildId);
				const after = {guild_id: guildId, image_id: id, hash, uploaded_at: new Date()};
				await onboarding.upsertImage(after);
				stored();
				if (before) await releaseSoverixBannerImage(imageOf(before), 'soverix_onboarding_image_replaced');
				await recordChange(guildId, userId, after);
			});
		},
	);
}

/** Call it under the update lock of the guild. Returns what was removed. */
export async function removeSoverixOnboardingImage(
	guildId: GuildID,
	reason: string,
): Promise<SoverixOnboardingImageRow | null> {
	const row = await onboarding.getImage(guildId);
	if (!row) return null;
	await onboarding.deleteImage(guildId);
	await releaseSoverixBannerImage(imageOf(row), reason);
	return row;
}

/** Call it under the update lock of the guild. */
export async function removeOwnSoverixOnboardingImage(guildId: GuildID, userId: UserID): Promise<void> {
	if (await removeSoverixOnboardingImage(guildId, 'soverix_onboarding_image_removed')) {
		await recordChange(guildId, userId, null);
	}
}

export interface SoverixOnboardingAdminImage {
	guild_id: string;
	guild_name: string | null;
	image_url: string;
	uploaded_at: string;
}

/** For staff, the newest first. */
export async function listSoverixOnboardingImages(): Promise<Array<SoverixOnboardingAdminImage>> {
	const rows = await onboarding.listImages();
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
