// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID, type GuildID} from '@app/api/BrandedTypes';
import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware, type RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import type {GuildMember} from '@app/api/models/GuildMember';
import {removeOwnSoverixHomeCover, setSoverixHomeCover} from '@app/api/soverix_server_home/SoverixServerHomeCover';
import {getSoverixHomePrivacy, setSoverixHomePersonShown} from '@app/api/soverix_server_home/SoverixServerHomePrivacy';
import {soverixServerHomeRepository as homes} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import {
	assertSoverixHomeEnabled,
	getSoverixHome,
	getSoverixHomePeopleBlock,
	getSoverixHomeSettings,
	updateSoverixHome,
} from '@app/api/soverix_server_home/SoverixServerHomeService';
import {leaveSoverixHomeTeam} from '@app/api/soverix_server_home/SoverixServerHomeTeam';
import {announceSoverixHomeTeamsOf} from '@app/api/soverix_server_home/SoverixServerHomeTeamSettings';
import type {HonoApp, HonoEnv} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {MissingAccessError} from '@fluxer/errors/src/domains/core/MissingAccessError';
import {GuildIdParam} from '@fluxer/schema/src/domains/common/CommonParamSchemas';
import {
	SoverixHomeBlockParam,
	SoverixHomeCoverRequest,
	SoverixHomePrivacyRequest,
	SoverixHomeUpdateRequest,
} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';
import type {Context} from 'hono';
import {ms} from 'itty-time';

const rateLimit = (bucket: string, limit: number, windowMs: number): RouteRateLimitConfig =>
	({bucket, config: {limit, windowMs}}) as RouteRateLimitConfig;

const READ_LIMIT = rateLimit('soverix:home:read', 60, ms('10 seconds'));
const PEOPLE_LIMIT = rateLimit('soverix:home:people', 20, ms('10 seconds'));
const WRITE_LIMIT = rateLimit('soverix:home:update::guild_id', 20, ms('1 minute'));
const PRIVACY_LIMIT = rateLimit('soverix:home:privacy', 10, ms('1 minute'));
const COVER_LIMIT = rateLimit('soverix:home:cover::guild_id', 10, ms('5 minutes'));

/** Only for real members: somebody who just visits the community gets nothing. */
async function requireMember(ctx: Context<HonoEnv>, guildId: GuildID): Promise<GuildMember> {
	const member = await getGuildRepository().getMember(guildId, ctx.get('user').id);
	if (!member) throw new MissingAccessError();
	return member;
}

async function requireManageGuild(ctx: Context<HonoEnv>, guildId: GuildID): Promise<void> {
	const {checkPermission} = await ctx.get('guildService').getGuildAuthenticated({userId: ctx.get('user').id, guildId});
	await checkPermission(Permissions.MANAGE_GUILD);
}

/* No OpenAPI() metadata on purpose: openapi.json stays identical to upstream. */
export function SoverixServerHomeController(app: HonoApp) {
	app.get('/soverix/server-home/config', RateLimitMiddleware(READ_LIMIT), LoginRequired, async (ctx) =>
		ctx.json({enabled: await homes.isEnabled()}),
	);
	app.get('/users/@me/soverix-home', RateLimitMiddleware(READ_LIMIT), LoginRequired, DefaultUserOnly, async (ctx) => {
		await assertSoverixHomeEnabled();
		return ctx.json(await getSoverixHomePrivacy(ctx.get('user').id));
	});
	app.patch(
		'/users/@me/soverix-home',
		RateLimitMiddleware(PRIVACY_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('json', SoverixHomePrivacyRequest),
		async (ctx) => {
			await assertSoverixHomeEnabled();
			const userId = ctx.get('user').id;
			const {shown} = ctx.req.valid('json');
			await setSoverixHomePersonShown(userId, shown);
			if (shown) await announceSoverixHomeTeamsOf(userId);
			return ctx.json(await getSoverixHomePrivacy(userId));
		},
	);
	app.delete(
		'/users/@me/soverix-home/left-teams/:guild_id',
		RateLimitMiddleware(PRIVACY_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await assertSoverixHomeEnabled();
			const userId = ctx.get('user').id;
			await homes.deleteLeftTeam(userId, createGuildID(ctx.req.valid('param').guild_id));
			return ctx.json(await getSoverixHomePrivacy(userId));
		},
	);
	app.delete(
		'/guilds/:guild_id/soverix-home/team/@me',
		RateLimitMiddleware(PRIVACY_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await assertSoverixHomeEnabled();
			const member = await requireMember(ctx, createGuildID(ctx.req.valid('param').guild_id));
			await leaveSoverixHomeTeam(member.guildId, member.userId);
			return ctx.json(await getSoverixHome(member));
		},
	);
	app.get(
		'/guilds/:guild_id/soverix-home',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await assertSoverixHomeEnabled();
			const member = await requireMember(ctx, createGuildID(ctx.req.valid('param').guild_id));
			return ctx.json(await getSoverixHome(member));
		},
	);
	app.get(
		'/guilds/:guild_id/soverix-home/blocks/:type',
		RateLimitMiddleware(PEOPLE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', SoverixHomeBlockParam),
		async (ctx) => {
			await assertSoverixHomeEnabled();
			const {guild_id, type} = ctx.req.valid('param');
			const member = await requireMember(ctx, createGuildID(guild_id));
			return ctx.json(await getSoverixHomePeopleBlock(type, member));
		},
	);
	app.get(
		'/guilds/:guild_id/soverix-home/settings',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await assertSoverixHomeEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			return ctx.json(await getSoverixHomeSettings(guildId));
		},
	);
	app.put(
		'/guilds/:guild_id/soverix-home/settings',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixHomeUpdateRequest),
		async (ctx) => {
			await assertSoverixHomeEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			await ctx
				.get('guildService')
				.withUpdateLock(guildId, () => updateSoverixHome(guildId, ctx.get('user').id, ctx.req.valid('json')));
			return ctx.json(await getSoverixHomeSettings(guildId));
		},
	);
	app.put(
		'/guilds/:guild_id/soverix-home/cover',
		RateLimitMiddleware(COVER_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixHomeCoverRequest),
		async (ctx) => {
			await assertSoverixHomeEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			await setSoverixHomeCover(guildId, ctx.get('user').id, ctx.req.valid('json').image, (fn) =>
				ctx.get('guildService').withUpdateLock(guildId, fn),
			);
			return ctx.json(await getSoverixHomeSettings(guildId));
		},
	);
	app.delete(
		'/guilds/:guild_id/soverix-home/cover',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await assertSoverixHomeEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			await ctx
				.get('guildService')
				.withUpdateLock(guildId, () => removeOwnSoverixHomeCover(guildId, ctx.get('user').id));
			return ctx.json(await getSoverixHomeSettings(guildId));
		},
	);
}
