// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID, type GuildID} from '@app/api/BrandedTypes';
import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware, type RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {listSoverixGuildTagIcons} from '@app/api/soverix_guild_tags/SoverixGuildTagIcons';
import {soverixGuildTagRepository as tags} from '@app/api/soverix_guild_tags/SoverixGuildTagRepository';
import {
	assertSoverixGuildTagsEnabled,
	getOwnSoverixGuildTag,
	getSoverixGuildTagCard,
	mapSoverixGuildTagSettings,
	selectOwnSoverixGuildTag,
	updateSoverixGuildTag,
} from '@app/api/soverix_guild_tags/SoverixGuildTagService';
import type {HonoApp, HonoEnv} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {GuildIdParam} from '@fluxer/schema/src/domains/common/CommonParamSchemas';
import {SoverixGuildTagUpdateRequest} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';
import {SnowflakeType} from '@fluxer/schema/src/primitives/SchemaPrimitives';
import type {Context} from 'hono';
import {ms} from 'itty-time';
import {z} from 'zod';

const rateLimit = (bucket: string, limit: number, windowMs: number): RouteRateLimitConfig =>
	({bucket, config: {limit, windowMs}}) as RouteRateLimitConfig;

const READ_LIMIT = rateLimit('soverix:guild_tag:read', 60, ms('10 seconds'));
const GUILD_WRITE_LIMIT = rateLimit('soverix:guild_tag:update::guild_id', 5, ms('1 minute'));
const SELECT_LIMIT = rateLimit('soverix:guild_tag:select', 10, ms('1 minute'));

const SelectRequest = z.object({guild_id: SnowflakeType.nullable()});

async function requireManageGuild(ctx: Context<HonoEnv>, guildId: GuildID): Promise<void> {
	const {checkPermission} = await ctx.get('guildService').getGuildAuthenticated({userId: ctx.get('user').id, guildId});
	await checkPermission(Permissions.MANAGE_GUILD);
}

/* These routes have no OpenAPI() metadata on purpose: openapi.json stays identical to upstream. */
export function SoverixGuildTagController(app: HonoApp) {
	app.get('/soverix/guild-tags/config', RateLimitMiddleware(READ_LIMIT), LoginRequired, async (ctx) =>
		ctx.json({enabled: await tags.isEnabled()}),
	);
	app.get('/soverix/guild-tags/icons', RateLimitMiddleware(READ_LIMIT), LoginRequired, DefaultUserOnly, async (ctx) => {
		await assertSoverixGuildTagsEnabled();
		return ctx.json({categories: await listSoverixGuildTagIcons()});
	});
	app.get(
		'/soverix/guild-tags/:guild_id',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await assertSoverixGuildTagsEnabled();
			return ctx.json(await getSoverixGuildTagCard(createGuildID(ctx.req.valid('param').guild_id)));
		},
	);
	app.get(
		'/guilds/:guild_id/soverix-tag',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await assertSoverixGuildTagsEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			return ctx.json(mapSoverixGuildTagSettings(await tags.getTag(guildId)));
		},
	);
	app.put(
		'/guilds/:guild_id/soverix-tag',
		RateLimitMiddleware(GUILD_WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixGuildTagUpdateRequest),
		async (ctx) => {
			await assertSoverixGuildTagsEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			const row = await ctx
				.get('guildService')
				.withUpdateLock(guildId, () => updateSoverixGuildTag(guildId, ctx.get('user').id, ctx.req.valid('json')));
			return ctx.json(mapSoverixGuildTagSettings(row));
		},
	);
	app.get(
		'/users/@me/soverix-guild-tag',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		async (ctx) => {
			await assertSoverixGuildTagsEnabled();
			return ctx.json(await getOwnSoverixGuildTag(ctx.get('user').id));
		},
	);
	app.put(
		'/users/@me/soverix-guild-tag',
		RateLimitMiddleware(SELECT_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('json', SelectRequest),
		async (ctx) => {
			await assertSoverixGuildTagsEnabled();
			const {guild_id: guildId} = ctx.req.valid('json');
			await selectOwnSoverixGuildTag(ctx.get('user').id, guildId === null ? null : createGuildID(guildId));
			return ctx.json(await getOwnSoverixGuildTag(ctx.get('user').id));
		},
	);
}
