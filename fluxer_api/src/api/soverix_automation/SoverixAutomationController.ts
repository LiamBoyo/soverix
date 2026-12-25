// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID, type GuildID} from '@app/api/BrandedTypes';
import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware, type RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {
	assertSoverixAutomationEnabled,
	mapSoverixAutomationSettings,
	updateSoverixAutomation,
} from '@app/api/soverix_automation/SoverixAutomationService';
import {
	deleteSoverixAutomationTest,
	sendSoverixAutomationTest,
} from '@app/api/soverix_automation/SoverixAutomationTestMessage';
import {soverixWordFilterRepository as wordFilters} from '@app/api/soverix_automation/SoverixWordFilterRepository';
import {
	assertSoverixWordFilterEnabled,
	getSoverixWordFilter,
	mapSoverixWordFilter,
	testSoverixWordFilter,
	updateSoverixWordFilter,
} from '@app/api/soverix_automation/SoverixWordFilterService';
import type {HonoApp, HonoEnv} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {GuildIdParam} from '@fluxer/schema/src/domains/common/CommonParamSchemas';
import {
	SoverixAutomationTestParam,
	SoverixAutomationTestRequest,
	SoverixAutomationUpdateRequest,
} from '@fluxer/schema/src/domains/guild/SoverixAutomationSchemas';
import {
	SoverixWordFilterTestRequest,
	SoverixWordFilterUpdateRequest,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import type {Context} from 'hono';
import {ms} from 'itty-time';

const rateLimit = (bucket: string, limit: number, windowMs: number): RouteRateLimitConfig =>
	({bucket, config: {limit, windowMs}}) as RouteRateLimitConfig;

const READ_LIMIT = rateLimit('soverix:automation:read', 60, ms('10 seconds'));
const WRITE_LIMIT = rateLimit('soverix:automation:update::guild_id', 10, ms('1 minute'));
const TEST_LIMIT = rateLimit('soverix:automation:test::guild_id', 6, ms('1 minute'));
const WORD_TEST_LIMIT = rateLimit('soverix:automation:word-test::guild_id', 30, ms('1 minute'));
const TEST_DELETE_LIMIT = rateLimit('soverix:automation:test-delete::guild_id', 20, ms('1 minute'));

async function requireManageGuild(ctx: Context<HonoEnv>, guildId: GuildID): Promise<void> {
	const {checkPermission} = await ctx.get('guildService').getGuildAuthenticated({userId: ctx.get('user').id, guildId});
	await checkPermission(Permissions.MANAGE_GUILD);
}

/* No OpenAPI() metadata on purpose: openapi.json stays identical to upstream. */
export function SoverixAutomationController(app: HonoApp) {
	app.get('/soverix/automation/config', RateLimitMiddleware(READ_LIMIT), LoginRequired, async (ctx) =>
		ctx.json({enabled: await automation.isEnabled(), word_filter: await wordFilters.isSwitchedOn()}),
	);
	app.get(
		'/guilds/:guild_id/soverix-automation',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await assertSoverixAutomationEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			return ctx.json(await mapSoverixAutomationSettings(guildId, await automation.getGuild(guildId)));
		},
	);
	app.put(
		'/guilds/:guild_id/soverix-automation',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixAutomationUpdateRequest),
		async (ctx) => {
			await assertSoverixAutomationEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			const row = await ctx
				.get('guildService')
				.withUpdateLock(guildId, () => updateSoverixAutomation(guildId, ctx.get('user').id, ctx.req.valid('json')));
			return ctx.json(await mapSoverixAutomationSettings(guildId, row));
		},
	);
	app.post(
		'/guilds/:guild_id/soverix-automation/test',
		RateLimitMiddleware(TEST_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixAutomationTestRequest),
		async (ctx) => {
			await assertSoverixAutomationEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			return ctx.json(
				await sendSoverixAutomationTest(ctx.get('channelService'), guildId, ctx.get('user'), ctx.req.valid('json')),
			);
		},
	);
	app.delete(
		'/guilds/:guild_id/soverix-automation/test/:message_id',
		RateLimitMiddleware(TEST_DELETE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', SoverixAutomationTestParam),
		async (ctx) => {
			const {guild_id, message_id} = ctx.req.valid('param');
			await requireManageGuild(ctx, createGuildID(guild_id));
			await deleteSoverixAutomationTest(ctx.get('channelService'), guild_id, message_id);
			return ctx.body(null, 204);
		},
	);
	app.get(
		'/guilds/:guild_id/soverix-automation/word-filter',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await assertSoverixWordFilterEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			return ctx.json(await mapSoverixWordFilter(guildId, await getSoverixWordFilter(guildId)));
		},
	);
	app.put(
		'/guilds/:guild_id/soverix-automation/word-filter',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixWordFilterUpdateRequest),
		async (ctx) => {
			await assertSoverixWordFilterEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			const userId = ctx.get('user').id;
			const {checkPermission, hasPermission} = await ctx.get('guildService').getGuildAuthenticated({userId, guildId});
			await checkPermission(Permissions.MANAGE_GUILD);
			const settings = await ctx
				.get('guildService')
				.withUpdateLock(guildId, () =>
					updateSoverixWordFilter(guildId, userId, ctx.req.valid('json'), () =>
						hasPermission(Permissions.MODERATE_MEMBERS),
					),
				);
			return ctx.json(await mapSoverixWordFilter(guildId, settings));
		},
	);
	app.post(
		'/guilds/:guild_id/soverix-automation/word-filter/test',
		RateLimitMiddleware(WORD_TEST_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixWordFilterTestRequest),
		async (ctx) => {
			await assertSoverixWordFilterEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			return ctx.json(await testSoverixWordFilter(guildId, ctx.req.valid('json')));
		},
	);
}
