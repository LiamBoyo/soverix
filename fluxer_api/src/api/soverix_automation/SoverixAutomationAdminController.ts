// SPDX-License-Identifier: AGPL-3.0-or-later

import {AdminAuditReadActions} from '@app/api/admin/AdminAuditActions';
import {recordAdminRead, recordAdminWrite} from '@app/api/admin/AdminAuditRecorder';
import {requireAdminACL} from '@app/api/middleware/AdminMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {AdminRateLimitConfigs} from '@app/api/rate_limit_configs/AdminRateLimitConfig';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {getSoverixSenderState, setSoverixSender} from '@app/api/soverix_automation/SoverixAutomationSenderAccount';
import {soverixAutoRoleRepository as autoRoles} from '@app/api/soverix_automation/SoverixAutoRoleRepository';
import {soverixCaseRepository as caseLog} from '@app/api/soverix_automation/SoverixCaseRepository';
import {soverixProtectionCache} from '@app/api/soverix_automation/SoverixProtectionCache';
import {soverixProtectionRepository as protections} from '@app/api/soverix_automation/SoverixProtectionRepository';
import {setSoverixProtectionSwitch} from '@app/api/soverix_automation/SoverixProtectionService';
import {soverixWordFilterCache} from '@app/api/soverix_automation/SoverixWordFilterCache';
import {soverixWordFilterRepository as wordFilters} from '@app/api/soverix_automation/SoverixWordFilterRepository';
import {setSoverixWordFilterSwitch} from '@app/api/soverix_automation/SoverixWordFilterService';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {AdminACLs} from '@fluxer/constants/src/AdminACLs';
import {SoverixAutomationSenderRequest} from '@fluxer/schema/src/domains/guild/SoverixAutomationSchemas';
import {z} from 'zod';

const EnabledRequest = z.object({enabled: z.boolean()});

/* No OpenAPI() metadata on purpose, see SoverixAutomationController. */
export function SoverixAutomationAdminController(app: HonoApp) {
	app.get(
		'/admin/soverix/automation',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_LOOKUP),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_VIEW),
		async (ctx) => {
			const state = {
				enabled: await automation.isEnabled(),
				word_filter: await wordFilters.isSwitchedOn(),
				auto_role: await autoRoles.isSwitchedOn(),
				protection: await protections.isSwitchedOn(),
				case_log: await caseLog.isSwitchedOn(),
				sender: await getSoverixSenderState(),
			};
			await recordAdminRead(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: AdminAuditReadActions.GET_INSTANCE_CONFIG,
				metadata: {section: 'soverix_automation'},
			});
			return ctx.json(state);
		},
	);
	app.put(
		'/admin/soverix/automation/enabled',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', EnabledRequest),
		async (ctx) => {
			const {enabled} = ctx.req.valid('json');
			await automation.setEnabled(enabled);
			await soverixWordFilterCache.changed();
			await soverixProtectionCache.changed();
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_set_automation_enabled',
				metadata: {enabled},
			});
			return ctx.json({enabled});
		},
	);
	app.put(
		'/admin/soverix/automation/sender',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', SoverixAutomationSenderRequest),
		async (ctx) => {
			const {user_id} = ctx.req.valid('json');
			await setSoverixSender(user_id);
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_set_automation_sender',
				metadata: {user_id: user_id?.toString() ?? 'none'},
			});
			return ctx.json({sender: await getSoverixSenderState()});
		},
	);
	app.put(
		'/admin/soverix/automation/word-filter',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', EnabledRequest),
		async (ctx) => {
			const {enabled} = ctx.req.valid('json');
			await setSoverixWordFilterSwitch(enabled);
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_set_word_filter_enabled',
				metadata: {enabled},
			});
			return ctx.json({enabled});
		},
	);
	app.put(
		'/admin/soverix/automation/protection',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', EnabledRequest),
		async (ctx) => {
			const {enabled} = ctx.req.valid('json');
			await setSoverixProtectionSwitch(enabled);
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_set_protection_enabled',
				metadata: {enabled},
			});
			return ctx.json({enabled});
		},
	);
	app.put(
		'/admin/soverix/automation/auto-role',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', EnabledRequest),
		async (ctx) => {
			const {enabled} = ctx.req.valid('json');
			await autoRoles.setSwitchedOn(enabled);
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_set_auto_role_enabled',
				metadata: {enabled},
			});
			return ctx.json({enabled});
		},
	);
	app.put(
		'/admin/soverix/automation/case-log',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', EnabledRequest),
		async (ctx) => {
			const {enabled} = ctx.req.valid('json');
			await caseLog.setSwitchedOn(enabled);
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_set_case_log_enabled',
				metadata: {enabled},
			});
			return ctx.json({enabled});
		},
	);
}
