// SPDX-License-Identifier: AGPL-3.0-or-later

import {createChannelID, createGuildID, createRoleID, type GuildID} from '@app/api/BrandedTypes';
import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware, type RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import type {GuildMember} from '@app/api/models/GuildMember';
import {
	removeOwnSoverixOnboardingImage,
	setSoverixOnboardingImage,
} from '@app/api/soverix_onboarding/SoverixOnboardingImage';
import {soverixOnboardingRepository as onboarding} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';
import {
	acceptSoverixRules,
	assertSoverixOnboardingEnabled,
	dropSoverixOnboardingRole,
	finishSoverixOnboarding,
	getSoverixOnboarding,
	listSoverixOnboardings,
	pickSoverixOnboardingRole,
	saveSoverixOnboardingProgress,
} from '@app/api/soverix_onboarding/SoverixOnboardingService';
import {
	getSoverixOnboardingSettings,
	updateSoverixOnboarding,
} from '@app/api/soverix_onboarding/SoverixOnboardingSettings';
import type {HonoApp, HonoEnv} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {MissingAccessError} from '@fluxer/errors/src/domains/core/MissingAccessError';
import {GuildIdParam} from '@fluxer/schema/src/domains/common/CommonParamSchemas';
import {
	SoverixOnboardingAcceptRequest,
	SoverixOnboardingImageRequest,
	SoverixOnboardingProgressRequest,
	SoverixOnboardingRoleParam,
	SoverixOnboardingUpdateRequest,
} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';
import type {Context} from 'hono';
import {ms} from 'itty-time';

const rateLimit = (bucket: string, limit: number, windowMs: number): RouteRateLimitConfig =>
	({bucket, config: {limit, windowMs}}) as RouteRateLimitConfig;

const READ_LIMIT = rateLimit('soverix:onboarding:read', 60, ms('10 seconds'));
const STEP_LIMIT = rateLimit('soverix:onboarding:step', 60, ms('1 minute'));
const ROLE_LIMIT = rateLimit('soverix:onboarding:role', 60, ms('1 minute'));
const WRITE_LIMIT = rateLimit('soverix:onboarding:update::guild_id', 20, ms('1 minute'));
const IMAGE_LIMIT = rateLimit('soverix:onboarding:image::guild_id', 10, ms('5 minutes'));

/** Only for real members: somebody who just visits the community gets nothing. */
async function requireMember(ctx: Context<HonoEnv>, guildId: GuildID): Promise<GuildMember> {
	await assertSoverixOnboardingEnabled();
	const member = await getGuildRepository().getMember(guildId, ctx.get('user').id);
	if (!member) throw new MissingAccessError();
	return member;
}

async function requireManageGuild(ctx: Context<HonoEnv>, guildId: GuildID): Promise<void> {
	await assertSoverixOnboardingEnabled();
	const {checkPermission} = await ctx.get('guildService').getGuildAuthenticated({userId: ctx.get('user').id, guildId});
	await checkPermission(Permissions.MANAGE_GUILD);
}

const roleDeps = (ctx: Context<HonoEnv>) => ({
	guildService: ctx.get('guildService'),
	requestCache: ctx.get('requestCache'),
});

/* No OpenAPI() metadata on purpose: openapi.json stays identical to upstream. */
export function SoverixOnboardingController(app: HonoApp) {
	app.get('/soverix/onboarding/config', RateLimitMiddleware(READ_LIMIT), LoginRequired, async (ctx) =>
		ctx.json({enabled: await onboarding.isEnabled()}),
	);
	app.get(
		'/users/@me/soverix-onboarding',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		async (ctx) => {
			await assertSoverixOnboardingEnabled();
			return ctx.json(await listSoverixOnboardings(ctx.get('user').id));
		},
	);
	app.get(
		'/guilds/:guild_id/soverix-onboarding',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			const member = await requireMember(ctx, createGuildID(ctx.req.valid('param').guild_id));
			return ctx.json(await getSoverixOnboarding(member));
		},
	);
	app.patch(
		'/guilds/:guild_id/soverix-onboarding/@me',
		RateLimitMiddleware(STEP_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixOnboardingProgressRequest),
		async (ctx) => {
			const member = await requireMember(ctx, createGuildID(ctx.req.valid('param').guild_id));
			const {step, channel_id: channelId} = ctx.req.valid('json');
			const state = await saveSoverixOnboardingProgress(member, {
				...(step !== undefined && {step}),
				...(channelId !== undefined && {channel_id: channelId === null ? null : createChannelID(channelId)}),
			});
			return ctx.json({state});
		},
	);
	app.post(
		'/guilds/:guild_id/soverix-onboarding/@me/accept',
		RateLimitMiddleware(STEP_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixOnboardingAcceptRequest),
		async (ctx) => {
			const member = await requireMember(ctx, createGuildID(ctx.req.valid('param').guild_id));
			return ctx.json({state: await acceptSoverixRules(member, ctx.req.valid('json').version)});
		},
	);
	app.post(
		'/guilds/:guild_id/soverix-onboarding/@me/finish',
		RateLimitMiddleware(STEP_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			const member = await requireMember(ctx, createGuildID(ctx.req.valid('param').guild_id));
			return ctx.json({state: await finishSoverixOnboarding(member)});
		},
	);
	app.put(
		'/guilds/:guild_id/soverix-onboarding/@me/roles/:role_id',
		RateLimitMiddleware(ROLE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', SoverixOnboardingRoleParam),
		async (ctx) => {
			const {guild_id, role_id} = ctx.req.valid('param');
			const member = await requireMember(ctx, createGuildID(guild_id));
			return ctx.json(await pickSoverixOnboardingRole(roleDeps(ctx), member, createRoleID(role_id)));
		},
	);
	app.delete(
		'/guilds/:guild_id/soverix-onboarding/@me/roles/:role_id',
		RateLimitMiddleware(ROLE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', SoverixOnboardingRoleParam),
		async (ctx) => {
			const {guild_id, role_id} = ctx.req.valid('param');
			const member = await requireMember(ctx, createGuildID(guild_id));
			return ctx.json(await dropSoverixOnboardingRole(roleDeps(ctx), member, createRoleID(role_id)));
		},
	);
	app.get(
		'/guilds/:guild_id/soverix-onboarding/settings',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			return ctx.json(await getSoverixOnboardingSettings(guildId));
		},
	);
	app.put(
		'/guilds/:guild_id/soverix-onboarding/settings',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixOnboardingUpdateRequest),
		async (ctx) => {
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			await ctx
				.get('guildService')
				.withUpdateLock(guildId, () => updateSoverixOnboarding(guildId, ctx.get('user').id, ctx.req.valid('json')));
			return ctx.json(await getSoverixOnboardingSettings(guildId));
		},
	);
	app.put(
		'/guilds/:guild_id/soverix-onboarding/image',
		RateLimitMiddleware(IMAGE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixOnboardingImageRequest),
		async (ctx) => {
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			await setSoverixOnboardingImage(guildId, ctx.get('user').id, ctx.req.valid('json').image, (fn) =>
				ctx.get('guildService').withUpdateLock(guildId, fn),
			);
			return ctx.json(await getSoverixOnboardingSettings(guildId));
		},
	);
	app.delete(
		'/guilds/:guild_id/soverix-onboarding/image',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			await ctx
				.get('guildService')
				.withUpdateLock(guildId, () => removeOwnSoverixOnboardingImage(guildId, ctx.get('user').id));
			return ctx.json(await getSoverixOnboardingSettings(guildId));
		},
	);
}
