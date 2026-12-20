// SPDX-License-Identifier: AGPL-3.0-or-later

import {AdminAuditReadActions} from '@app/api/admin/AdminAuditActions';
import {recordAdminRead, recordAdminWrite} from '@app/api/admin/AdminAuditRecorder';
import {createUserID} from '@app/api/BrandedTypes';
import {requireAdminACL} from '@app/api/middleware/AdminMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {AdminRateLimitConfigs} from '@app/api/rate_limit_configs/AdminRateLimitConfig';
import {isSoverixLevelHotStoreSupported} from '@app/api/soverix_levels/SoverixLevelHotStore';
import {
	adjustSoverixXp,
	getSoverixLevelAdminUser,
	getSoverixLevelAnomalies,
	getSoverixLevelConfig,
	getSoverixLevelStats,
	rebuildSoverixLeaderboard,
	setSoverixLevelExclusion,
	setSoverixLevelMode,
	setSoverixLevelTuning,
} from '@app/api/soverix_levels/SoverixLevelService';
import type {HonoApp, HonoEnv} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {AdminACLs} from '@fluxer/constants/src/AdminACLs';
import {SOVERIX_LEVEL_DEFAULT_TUNING} from '@fluxer/constants/src/SoverixLevelConstants';
import {
	SoverixLevelAdjustRequest,
	type SoverixLevelAdminStateResponse,
	SoverixLevelExclusionRequest,
	SoverixLevelModeRequest,
	SoverixLevelTuningRequest,
} from '@fluxer/schema/src/domains/user/SoverixLevelSchemas';
import {SnowflakeType} from '@fluxer/schema/src/primitives/SchemaPrimitives';
import type {Context} from 'hono';
import {z} from 'zod';

const UserParam = z.object({user_id: SnowflakeType});

const readInstance = (ctx: Context<HonoEnv>, section: string) =>
	recordAdminRead(ctx, {
		targetType: 'instance_config',
		targetId: 0n,
		action: AdminAuditReadActions.GET_INSTANCE_CONFIG,
		metadata: {section},
	});

async function adminState(): Promise<SoverixLevelAdminStateResponse> {
	const config = await getSoverixLevelConfig();
	return {
		mode: config.mode,
		tuning: config.tuning,
		defaults: {...SOVERIX_LEVEL_DEFAULT_TUNING},
		store_available: isSoverixLevelHotStoreSupported(),
		stats: await getSoverixLevelStats(),
	};
}

/* No OpenAPI() metadata on purpose, see SoverixLevelController. Every route, readers too, writes an audit entry. */
export function SoverixLevelAdminController(app: HonoApp) {
	app.get(
		'/admin/soverix/levels',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_LOOKUP),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_VIEW),
		async (ctx) => {
			const state = await adminState();
			await readInstance(ctx, 'soverix_levels');
			return ctx.json(state);
		},
	);
	app.put(
		'/admin/soverix/levels/mode',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', SoverixLevelModeRequest),
		async (ctx) => {
			const {mode} = ctx.req.valid('json');
			const before = (await getSoverixLevelConfig()).mode;
			await setSoverixLevelMode(mode);
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_set_levels_mode',
				metadata: {mode, before},
			});
			return ctx.json(await adminState());
		},
	);
	app.put(
		'/admin/soverix/levels/tuning',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', SoverixLevelTuningRequest),
		async (ctx) => {
			const tuning = ctx.req.valid('json');
			await setSoverixLevelTuning(tuning);
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_set_levels_tuning',
				metadata: {tuning: JSON.stringify(tuning)},
			});
			return ctx.json(await adminState());
		},
	);
	app.get(
		'/admin/soverix/levels/anomalies',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_LOOKUP),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_VIEW),
		async (ctx) => {
			const anomalies = await getSoverixLevelAnomalies();
			await readInstance(ctx, 'soverix_levels_anomalies');
			return ctx.json(anomalies);
		},
	);
	app.post(
		'/admin/soverix/levels/leaderboard/rebuild',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_BULK_OPERATION),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		async (ctx) => {
			const result = await rebuildSoverixLeaderboard();
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_rebuild_levels_leaderboard',
				metadata: {users: result.users, listed: result.listed},
			});
			return ctx.json(result);
		},
	);
	app.get(
		'/admin/soverix/levels/users/:user_id',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_LOOKUP),
		requireAdminACL(AdminACLs.USER_LOOKUP),
		Validator('param', UserParam),
		async (ctx) => {
			const userId = createUserID(ctx.req.valid('param').user_id);
			const detail = await getSoverixLevelAdminUser(userId);
			await recordAdminRead(ctx, {
				targetType: 'user',
				targetId: BigInt(userId),
				action: AdminAuditReadActions.GET_USER,
				metadata: {section: 'soverix_level'},
			});
			return ctx.json(detail);
		},
	);
	app.post(
		'/admin/soverix/levels/users/:user_id/adjust',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_USER_MODIFY),
		requireAdminACL(AdminACLs.USER_UPDATE_FLAGS),
		Validator('param', UserParam),
		Validator('json', SoverixLevelAdjustRequest),
		async (ctx) => {
			const userId = createUserID(ctx.req.valid('param').user_id);
			const {delta, reset, reason} = ctx.req.valid('json');
			const result = await adjustSoverixXp({
				actorId: createUserID(BigInt(ctx.get('adminUserId'))),
				userId,
				delta,
				reset,
				reason,
			});
			await recordAdminWrite(ctx, {
				targetType: 'user',
				targetId: BigInt(userId),
				action: reset ? 'soverix_reset_level_xp' : 'soverix_adjust_level_xp',
				metadata: {delta, reason, total_before: result.total_before, total_after: result.total_after},
			});
			return ctx.json(await getSoverixLevelAdminUser(userId));
		},
	);
	app.put(
		'/admin/soverix/levels/users/:user_id/exclusion',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_USER_MODIFY),
		requireAdminACL(AdminACLs.USER_UPDATE_FLAGS),
		Validator('param', UserParam),
		Validator('json', SoverixLevelExclusionRequest),
		async (ctx) => {
			const userId = createUserID(ctx.req.valid('param').user_id);
			const {excluded, reason} = ctx.req.valid('json');
			await setSoverixLevelExclusion({
				actorId: createUserID(BigInt(ctx.get('adminUserId'))),
				userId,
				excluded,
				reason,
			});
			await recordAdminWrite(ctx, {
				targetType: 'user',
				targetId: BigInt(userId),
				action: excluded ? 'soverix_exclude_from_levels' : 'soverix_include_in_levels',
				metadata: {reason},
			});
			return ctx.json(await getSoverixLevelAdminUser(userId));
		},
	);
}
