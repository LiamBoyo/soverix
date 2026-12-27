// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID, createUserID, type GuildID} from '@app/api/BrandedTypes';
import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware, type RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {getSoverixCaseAccess, requireSoverixCaseAccess} from '@app/api/soverix_automation/SoverixCaseAccess';
import {isSoverixCaseLogOn} from '@app/api/soverix_automation/SoverixCaseHooks';
import {
	addSoverixCaseNote,
	assertSoverixCasesEnabled,
	editSoverixCase,
	listSoverixCases,
	previewSoverixWarning,
	type SoverixCaseReader,
	summarizeSoverixCases,
	voidSoverixCase,
	warnSoverixMember,
} from '@app/api/soverix_automation/SoverixCaseService';
import {mapSoverixCaseSettings, updateSoverixCaseSettings} from '@app/api/soverix_automation/SoverixCaseSettings';
import {assertSoverixWarningsEnabled} from '@app/api/soverix_automation/SoverixProtectionService';
import type {HonoApp, HonoEnv} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import type {SoverixCaseAccessKey} from '@fluxer/constants/src/SoverixCaseConstants';
import {GuildIdParam, GuildIdUserIdParam} from '@fluxer/schema/src/domains/common/CommonParamSchemas';
import {
	type SoverixCaseAccessResponse,
	SoverixCaseListQuery,
	SoverixCaseParam,
	SoverixCaseSettingsRequest,
	SoverixCaseTextRequest,
	SoverixCaseWarnPreviewQuery,
	SoverixCaseWarnRequest,
} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
import type {Context} from 'hono';
import {ms} from 'itty-time';

const rateLimit = (bucket: string, limit: number, windowMs: number): RouteRateLimitConfig =>
	({bucket, config: {limit, windowMs}}) as RouteRateLimitConfig;

const READ_LIMIT = rateLimit('soverix:cases:read', 60, ms('10 seconds'));
const SETTINGS_LIMIT = rateLimit('soverix:cases:settings::guild_id', 10, ms('1 minute'));
const WRITE_LIMIT = rateLimit('soverix:cases:write::guild_id', 30, ms('1 minute'));

async function authenticate(ctx: Context<HonoEnv>, guildId: GuildID) {
	const userId = ctx.get('user').id;
	return {userId, guildId, auth: await ctx.get('guildService').getGuildAuthenticated({userId, guildId})};
}

async function authorize(
	ctx: Context<HonoEnv>,
	guildId: GuildID,
	key: SoverixCaseAccessKey,
): Promise<SoverixCaseReader> {
	await assertSoverixCasesEnabled();
	const reader = await authenticate(ctx, guildId);
	const channels = ctx.get('channelService');
	return {...reader, channels, access: await requireSoverixCaseAccess(reader.auth, guildId, reader.userId, key)};
}

/* No OpenAPI() metadata on purpose, see SoverixAutomationController. */
export function SoverixCaseController(app: HonoApp) {
	// Every member may ask what they can do. It decides what the menus show.
	app.get(
		'/guilds/:guild_id/soverix-automation/cases/access',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await assertSoverixWarningsEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			const {auth, userId} = await authenticate(ctx, guildId);
			const access = await getSoverixCaseAccess(auth, guildId, userId);
			const body: SoverixCaseAccessResponse = {...access, enabled: await isSoverixCaseLogOn(guildId)};
			return ctx.json(body);
		},
	);
	app.get(
		'/guilds/:guild_id/soverix-automation/cases/settings',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await assertSoverixCasesEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			const {auth, userId} = await authenticate(ctx, guildId);
			await auth.checkPermission(Permissions.MANAGE_GUILD);
			return ctx.json(await mapSoverixCaseSettings(auth, guildId, userId));
		},
	);
	app.put(
		'/guilds/:guild_id/soverix-automation/cases/settings',
		RateLimitMiddleware(SETTINGS_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixCaseSettingsRequest),
		async (ctx) => {
			await assertSoverixCasesEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			const {auth, userId} = await authenticate(ctx, guildId);
			await auth.checkPermission(Permissions.MANAGE_GUILD);
			await ctx
				.get('guildService')
				.withUpdateLock(guildId, () => updateSoverixCaseSettings(auth, guildId, userId, ctx.req.valid('json')));
			return ctx.json(await mapSoverixCaseSettings(auth, guildId, userId));
		},
	);
	app.get(
		'/guilds/:guild_id/soverix-automation/cases',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('query', SoverixCaseListQuery),
		async (ctx) => {
			const reader = await authorize(ctx, createGuildID(ctx.req.valid('param').guild_id), 'view');
			return ctx.json(await listSoverixCases(reader, ctx.req.valid('query')));
		},
	);
	app.get(
		'/guilds/:guild_id/soverix-automation/cases/members/:user_id',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdUserIdParam),
		async (ctx) => {
			const {guild_id, user_id} = ctx.req.valid('param');
			const {guildId} = await authorize(ctx, createGuildID(guild_id), 'view');
			return ctx.json(await summarizeSoverixCases(guildId, createUserID(user_id)));
		},
	);
	// Before a warning: the ready reasons, whether it brings a timeout, and what a message would be quoted as.
	app.get(
		'/guilds/:guild_id/soverix-automation/cases/members/:user_id/warnings/preview',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdUserIdParam),
		Validator('query', SoverixCaseWarnPreviewQuery),
		async (ctx) => {
			const {guild_id, user_id} = ctx.req.valid('param');
			const {channel_id, message_id} = ctx.req.valid('query');
			const reader = await authorize(ctx, createGuildID(guild_id), 'warn');
			const ref = channel_id !== undefined && message_id !== undefined ? {channel_id, message_id} : null;
			return ctx.json(await previewSoverixWarning(reader, createUserID(user_id), ref));
		},
	);
	app.post(
		'/guilds/:guild_id/soverix-automation/cases/members/:user_id/warnings',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdUserIdParam),
		Validator('json', SoverixCaseWarnRequest),
		async (ctx) => {
			const {guild_id, user_id} = ctx.req.valid('param');
			const reader = await authorize(ctx, createGuildID(guild_id), 'warn');
			return ctx.json(await warnSoverixMember(reader, createUserID(user_id), ctx.req.valid('json')));
		},
	);
	app.post(
		'/guilds/:guild_id/soverix-automation/cases/members/:user_id/notes',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdUserIdParam),
		Validator('json', SoverixCaseTextRequest),
		async (ctx) => {
			const {guild_id, user_id} = ctx.req.valid('param');
			const reader = await authorize(ctx, createGuildID(guild_id), 'view');
			return ctx.json(await addSoverixCaseNote(reader, createUserID(user_id), ctx.req.valid('json').text));
		},
	);
	app.patch(
		'/guilds/:guild_id/soverix-automation/cases/:case_number',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', SoverixCaseParam),
		Validator('json', SoverixCaseTextRequest),
		async (ctx) => {
			const {guild_id, case_number} = ctx.req.valid('param');
			const reader = await authorize(ctx, createGuildID(guild_id), 'view');
			return ctx.json(
				await ctx
					.get('guildService')
					.withUpdateLock(reader.guildId, () => editSoverixCase(reader, case_number, ctx.req.valid('json').text)),
			);
		},
	);
	app.delete(
		'/guilds/:guild_id/soverix-automation/cases/:case_number',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', SoverixCaseParam),
		async (ctx) => {
			const {guild_id, case_number} = ctx.req.valid('param');
			const reader = await authorize(ctx, createGuildID(guild_id), 'manage');
			return ctx.json(
				await ctx.get('guildService').withUpdateLock(reader.guildId, () => voidSoverixCase(reader, case_number)),
			);
		},
	);
}
