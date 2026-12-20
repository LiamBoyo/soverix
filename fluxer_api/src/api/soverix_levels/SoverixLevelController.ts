// SPDX-License-Identifier: AGPL-3.0-or-later

import {createUserID} from '@app/api/BrandedTypes';
import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware, type RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {
	getOwnSoverixLevel,
	getSoverixLeaderboard,
	getSoverixLevelConfig,
	getSoverixProfileLevel,
	getSoverixRankCard,
	updateOwnSoverixLevelSettings,
} from '@app/api/soverix_levels/SoverixLevelService';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {SoverixLevelSettingsUpdateRequest} from '@fluxer/schema/src/domains/user/SoverixLevelSchemas';
import {SnowflakeType} from '@fluxer/schema/src/primitives/SchemaPrimitives';
import {ms} from 'itty-time';
import {z} from 'zod';

const rateLimit = (bucket: string, limit: number, windowMs: number): RouteRateLimitConfig =>
	({bucket, config: {limit, windowMs}}) as RouteRateLimitConfig;

const READ_LIMIT = rateLimit('soverix:levels:read', 60, ms('10 seconds'));
const WRITE_LIMIT = rateLimit('soverix:levels:update', 20, ms('1 minute'));
const BOARD_LIMIT = rateLimit('soverix:levels:leaderboard', 30, ms('10 seconds'));

const UserParam = z.object({user_id: SnowflakeType});
const PageQuery = z.object({page: z.coerce.number().int().min(1).max(1000).optional()});

/*
 * Signed-in users only (401 without a session); nothing here is public. No OpenAPI() metadata on purpose:
 * openapi.json stays identical to upstream.
 */
export function SoverixLevelController(app: HonoApp) {
	app.get('/soverix/levels/config', RateLimitMiddleware(READ_LIMIT), LoginRequired, async (ctx) =>
		ctx.json({enabled: (await getSoverixLevelConfig()).mode === 'on'}),
	);
	app.get('/users/@me/soverix-level', RateLimitMiddleware(READ_LIMIT), LoginRequired, DefaultUserOnly, async (ctx) =>
		ctx.json(await getOwnSoverixLevel(ctx.get('user').id)),
	);
	app.patch(
		'/users/@me/soverix-level',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('json', SoverixLevelSettingsUpdateRequest),
		async (ctx) => ctx.json(await updateOwnSoverixLevelSettings(ctx.get('user').id, ctx.req.valid('json'))),
	);
	app.get(
		'/soverix/levels/users/:user_id/profile',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', UserParam),
		async (ctx) => ctx.json(await getSoverixProfileLevel(createUserID(BigInt(ctx.req.valid('param').user_id)))),
	);
	app.get(
		'/soverix/levels/users/:user_id/card',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', UserParam),
		async (ctx) =>
			ctx.json(await getSoverixRankCard(ctx.get('user').id, createUserID(BigInt(ctx.req.valid('param').user_id)))),
	);
	app.get(
		'/soverix/levels/leaderboard',
		RateLimitMiddleware(BOARD_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('query', PageQuery),
		async (ctx) => ctx.json(await getSoverixLeaderboard(ctx.req.valid('query').page ?? 1)),
	);
}
