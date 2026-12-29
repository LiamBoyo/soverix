// SPDX-License-Identifier: AGPL-3.0-or-later

import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware, type RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {
	getSoverixNewsDrafts,
	getSoverixNewsHistory,
	getSoverixNewsState,
	markSoverixNewsRead,
	setSoverixNewsAutoShow,
	takeSoverixNewsPopup,
} from '@app/api/soverix_news/SoverixNewsService';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {SOVERIX_NEWS_ENTRIES_MAX} from '@fluxer/constants/src/SoverixNewsConstants';
import {ms} from 'itty-time';
import {z} from 'zod';

const rateLimit = (bucket: string, limit: number, windowMs: number): RouteRateLimitConfig =>
	({bucket, config: {limit, windowMs}}) as RouteRateLimitConfig;

const READ_LIMIT = rateLimit('soverix:news:read', 40, ms('10 seconds'));
const WRITE_LIMIT = rateLimit('soverix:news:update', 30, ms('1 minute'));

/** Any text: an unknown version gets the entries that every client gets. */
const ClientVersion = z.string().max(64).optional();
const StateQuery = z.object({client_version: ClientVersion});
const HistoryQuery = z.object({
	client_version: ClientVersion,
	offset: z.coerce.number().int().min(0).max(SOVERIX_NEWS_ENTRIES_MAX).default(0),
});
const ReadRequest = z.object({ids: z.array(z.uuid()).min(1).max(SOVERIX_NEWS_ENTRIES_MAX)});
const SettingsRequest = z.object({auto_show: z.boolean()});

/* No OpenAPI() metadata on purpose: openapi.json stays identical to upstream. */
export function SoverixNewsController(app: HonoApp) {
	app.get(
		'/users/@me/soverix-news',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('query', StateQuery),
		async (ctx) => ctx.json(await getSoverixNewsState(ctx.get('user'), ctx.req.valid('query').client_version)),
	);
	app.patch(
		'/users/@me/soverix-news',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('json', SettingsRequest),
		async (ctx) => {
			await setSoverixNewsAutoShow(ctx.get('user').id, ctx.req.valid('json').auto_show);
			return ctx.body(null, 204);
		},
	);
	app.get(
		'/users/@me/soverix-news/history',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('query', HistoryQuery),
		async (ctx) => {
			const {offset, client_version: clientVersion} = ctx.req.valid('query');
			return ctx.json(await getSoverixNewsHistory(offset, clientVersion));
		},
	);
	app.get(
		'/users/@me/soverix-news/drafts',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		async (ctx) => ctx.json({entries: await getSoverixNewsDrafts(ctx.get('user'))}),
	);
	app.post(
		'/users/@me/soverix-news/popup',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('json', StateQuery),
		async (ctx) =>
			ctx.json({open: await takeSoverixNewsPopup(ctx.get('user').id, ctx.req.valid('json').client_version)}),
	);
	app.post(
		'/users/@me/soverix-news/read',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('json', ReadRequest),
		async (ctx) => {
			await markSoverixNewsRead(ctx.get('user').id, ctx.req.valid('json').ids);
			return ctx.body(null, 204);
		},
	);
}
