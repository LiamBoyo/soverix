// SPDX-License-Identifier: AGPL-3.0-or-later

import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware, type RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {soverixTypingStyleRepository as styles} from '@app/api/soverix_typing_style/SoverixTypingStyleRepository';
import {
	assertSoverixTypingStylesEnabled,
	getOwnSoverixTypingStyle,
	updateOwnSoverixTypingStyle,
} from '@app/api/soverix_typing_style/SoverixTypingStyleService';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {SoverixTypingStyleUpdateRequest} from '@fluxer/schema/src/domains/user/SoverixTypingStyleSchemas';
import {ms} from 'itty-time';

const rateLimit = (bucket: string, limit: number, windowMs: number): RouteRateLimitConfig =>
	({bucket, config: {limit, windowMs}}) as RouteRateLimitConfig;

const READ_LIMIT = rateLimit('soverix:typing_style:read', 60, ms('10 seconds'));
const WRITE_LIMIT = rateLimit('soverix:typing_style:update', 20, ms('1 minute'));

/* No OpenAPI() metadata on purpose: openapi.json stays identical to upstream. */
export function SoverixTypingStyleController(app: HonoApp) {
	app.get('/soverix/typing-style/config', RateLimitMiddleware(READ_LIMIT), LoginRequired, async (ctx) =>
		ctx.json({enabled: await styles.isEnabled()}),
	);
	app.get(
		'/users/@me/soverix-typing-style',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		async (ctx) => {
			await assertSoverixTypingStylesEnabled();
			return ctx.json(await getOwnSoverixTypingStyle(ctx.get('user').id));
		},
	);
	app.patch(
		'/users/@me/soverix-typing-style',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('json', SoverixTypingStyleUpdateRequest),
		async (ctx) => {
			await assertSoverixTypingStylesEnabled();
			return ctx.json(await updateOwnSoverixTypingStyle(ctx.get('user').id, ctx.req.valid('json')));
		},
	);
}
