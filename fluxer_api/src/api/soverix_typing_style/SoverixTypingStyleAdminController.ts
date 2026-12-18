// SPDX-License-Identifier: AGPL-3.0-or-later

import {AdminAuditReadActions} from '@app/api/admin/AdminAuditActions';
import {recordAdminRead, recordAdminWrite} from '@app/api/admin/AdminAuditRecorder';
import {requireAdminACL} from '@app/api/middleware/AdminMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {AdminRateLimitConfigs} from '@app/api/rate_limit_configs/AdminRateLimitConfig';
import {soverixTypingStyleRepository as styles} from '@app/api/soverix_typing_style/SoverixTypingStyleRepository';
import {setSoverixTypingStylesEnabled} from '@app/api/soverix_typing_style/SoverixTypingStyleService';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {AdminACLs} from '@fluxer/constants/src/AdminACLs';
import {z} from 'zod';

const EnabledRequest = z.object({enabled: z.boolean()});

/* No OpenAPI() metadata on purpose, see SoverixTypingStyleController. */
export function SoverixTypingStyleAdminController(app: HonoApp) {
	app.get(
		'/admin/soverix/typing-styles',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_LOOKUP),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_VIEW),
		async (ctx) => {
			const state = {enabled: await styles.isEnabled()};
			await recordAdminRead(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: AdminAuditReadActions.GET_INSTANCE_CONFIG,
				metadata: {section: 'soverix_typing_styles'},
			});
			return ctx.json(state);
		},
	);
	app.put(
		'/admin/soverix/typing-styles/enabled',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', EnabledRequest),
		async (ctx) => {
			const {enabled} = ctx.req.valid('json');
			await setSoverixTypingStylesEnabled(enabled);
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_set_typing_styles_enabled',
				metadata: {enabled},
			});
			return ctx.json({enabled});
		},
	);
}
