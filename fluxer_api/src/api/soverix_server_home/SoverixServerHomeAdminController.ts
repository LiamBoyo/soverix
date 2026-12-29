// SPDX-License-Identifier: AGPL-3.0-or-later

import {AdminAuditReadActions} from '@app/api/admin/AdminAuditActions';
import {recordAdminRead, recordAdminWrite} from '@app/api/admin/AdminAuditRecorder';
import {createGuildID} from '@app/api/BrandedTypes';
import {requireAdminACL} from '@app/api/middleware/AdminMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {AdminRateLimitConfigs} from '@app/api/rate_limit_configs/AdminRateLimitConfig';
import {listSoverixHomeCovers, removeSoverixHomeCover} from '@app/api/soverix_server_home/SoverixServerHomeCover';
import {soverixServerHomeRepository as homes} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {AdminACLs} from '@fluxer/constants/src/AdminACLs';
import {GuildIdParam} from '@fluxer/schema/src/domains/common/CommonParamSchemas';
import {z} from 'zod';

const EnabledRequest = z.object({enabled: z.boolean()});

/* No OpenAPI() metadata on purpose, see SoverixServerHomeController. */
export function SoverixServerHomeAdminController(app: HonoApp) {
	app.get(
		'/admin/soverix/server-home',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_LOOKUP),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_VIEW),
		async (ctx) => {
			const [enabled, covers] = await Promise.all([homes.isEnabled(), listSoverixHomeCovers()]);
			await recordAdminRead(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: AdminAuditReadActions.GET_INSTANCE_CONFIG,
				metadata: {section: 'soverix_server_home'},
			});
			return ctx.json({enabled, covers});
		},
	);
	app.put(
		'/admin/soverix/server-home/enabled',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', EnabledRequest),
		async (ctx) => {
			const {enabled} = ctx.req.valid('json');
			await homes.setEnabled(enabled);
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_set_server_home_enabled',
				metadata: {enabled},
			});
			return ctx.json({enabled});
		},
	);
	// Also while home pages are turned off.
	app.delete(
		'/admin/soverix/server-home/covers/:guild_id',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.GUILD_UPDATE_SETTINGS),
		Validator('param', GuildIdParam),
		async (ctx) => {
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			const removed = await ctx
				.get('guildService')
				.withUpdateLock(guildId, () => removeSoverixHomeCover(guildId, 'soverix_home_cover_removed_by_staff'));
			await recordAdminWrite(ctx, {
				targetType: 'guild',
				targetId: BigInt(guildId),
				action: 'soverix_remove_server_home_cover',
				metadata: {cover: removed && `${removed.cover_id}/${removed.hash}`},
			});
			return ctx.json({removed: removed !== null});
		},
	);
}
