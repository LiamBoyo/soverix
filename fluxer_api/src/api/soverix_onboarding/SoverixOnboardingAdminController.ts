// SPDX-License-Identifier: AGPL-3.0-or-later

import {AdminAuditReadActions} from '@app/api/admin/AdminAuditActions';
import {recordAdminRead, recordAdminWrite} from '@app/api/admin/AdminAuditRecorder';
import {createGuildID} from '@app/api/BrandedTypes';
import {requireAdminACL} from '@app/api/middleware/AdminMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {AdminRateLimitConfigs} from '@app/api/rate_limit_configs/AdminRateLimitConfig';
import {soverixOnboardingCache} from '@app/api/soverix_onboarding/SoverixOnboardingCache';
import {
	listSoverixOnboardingImages,
	removeSoverixOnboardingImage,
} from '@app/api/soverix_onboarding/SoverixOnboardingImage';
import {soverixOnboardingRepository as onboarding} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {AdminACLs} from '@fluxer/constants/src/AdminACLs';
import {GuildIdParam} from '@fluxer/schema/src/domains/common/CommonParamSchemas';
import {z} from 'zod';

const EnabledRequest = z.object({enabled: z.boolean()});

/* No OpenAPI() metadata on purpose, see SoverixOnboardingController. */
export function SoverixOnboardingAdminController(app: HonoApp) {
	app.get(
		'/admin/soverix/onboarding',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_LOOKUP),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_VIEW),
		async (ctx) => {
			const [enabled, images] = await Promise.all([onboarding.isEnabled(), listSoverixOnboardingImages()]);
			await recordAdminRead(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: AdminAuditReadActions.GET_INSTANCE_CONFIG,
				metadata: {section: 'soverix_onboarding'},
			});
			return ctx.json({enabled, images});
		},
	);
	app.put(
		'/admin/soverix/onboarding/enabled',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', EnabledRequest),
		async (ctx) => {
			const {enabled} = ctx.req.valid('json');
			await onboarding.setEnabled(enabled);
			await soverixOnboardingCache.changed();
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_set_onboarding_enabled',
				metadata: {enabled},
			});
			return ctx.json({enabled});
		},
	);
	// Also while the onboarding is turned off.
	app.delete(
		'/admin/soverix/onboarding/images/:guild_id',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.GUILD_UPDATE_SETTINGS),
		Validator('param', GuildIdParam),
		async (ctx) => {
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			const removed = await ctx
				.get('guildService')
				.withUpdateLock(guildId, () =>
					removeSoverixOnboardingImage(guildId, 'soverix_onboarding_image_removed_by_staff'),
				);
			await recordAdminWrite(ctx, {
				targetType: 'guild',
				targetId: BigInt(guildId),
				action: 'soverix_remove_onboarding_image',
				metadata: {image: removed && `${removed.image_id}/${removed.hash}`},
			});
			return ctx.json({removed: removed !== null});
		},
	);
}
