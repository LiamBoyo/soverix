// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID, createUserID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware, type RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {getSoverixSender} from '@app/api/soverix_automation/SoverixAutomationSenderAccount';
import {
	assertSoverixAutomationEnabled,
	mapSoverixAutomationSettings,
	updateSoverixAutomation,
} from '@app/api/soverix_automation/SoverixAutomationService';
import {
	deleteSoverixAutomationTest,
	sendSoverixAutomationTest,
} from '@app/api/soverix_automation/SoverixAutomationTestMessage';
import {soverixAutoRoleRepository as autoRoles} from '@app/api/soverix_automation/SoverixAutoRoleRepository';
import {
	assertSoverixAutoRoleEnabled,
	mapSoverixAutoRole,
	updateSoverixAutoRole,
} from '@app/api/soverix_automation/SoverixAutoRoleService';
import {
	getSoverixCaseAccess,
	isBelowInSoverixCases,
	isSoverixGuildOwner,
	requireSoverixCaseAccess,
	type SoverixGuildAuth,
} from '@app/api/soverix_automation/SoverixCaseAccess';
import {soverixCaseRepository as caseLog} from '@app/api/soverix_automation/SoverixCaseRepository';
import {soverixProtectionRepository as protections} from '@app/api/soverix_automation/SoverixProtectionRepository';
import {
	assertSoverixProtectionEnabled,
	assertSoverixWarningsEnabled,
	getSoverixProtection,
	mapSoverixProtection,
	testSoverixProtection,
	updateSoverixProtection,
} from '@app/api/soverix_automation/SoverixProtectionService';
import {wordFilterResetForbiddenError} from '@app/api/soverix_automation/SoverixWordFilterErrors';
import {soverixWordFilterRepository as wordFilters} from '@app/api/soverix_automation/SoverixWordFilterRepository';
import {
	assertSoverixWordFilterEnabled,
	getSoverixWordFilter,
	mapSoverixWordFilter,
	testSoverixWordFilter,
	updateSoverixWordFilter,
} from '@app/api/soverix_automation/SoverixWordFilterService';
import {listSoverixTimeouts} from '@app/api/soverix_automation/SoverixWordFilterTimeouts';
import {
	getSoverixMemberWarnings,
	listSoverixWarnings,
	resetSoverixWarnings,
} from '@app/api/soverix_automation/SoverixWordFilterWarnings';
import type {HonoApp, HonoEnv} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import type {SoverixCaseAccessKey} from '@fluxer/constants/src/SoverixCaseConstants';
import {MissingPermissionsError} from '@fluxer/errors/src/domains/core/MissingPermissionsError';
import {GuildIdParam, GuildIdUserIdParam} from '@fluxer/schema/src/domains/common/CommonParamSchemas';
import {
	SoverixAutomationTestParam,
	SoverixAutomationTestRequest,
	SoverixAutomationUpdateRequest,
} from '@fluxer/schema/src/domains/guild/SoverixAutomationSchemas';
import {SoverixAutoRoleUpdateRequest} from '@fluxer/schema/src/domains/guild/SoverixAutoRoleSchemas';
import {
	SoverixProtectionTestRequest,
	SoverixProtectionUpdateRequest,
} from '@fluxer/schema/src/domains/guild/SoverixProtectionSchemas';
import {
	SoverixWordFilterTestRequest,
	SoverixWordFilterUpdateRequest,
	SoverixWordFilterWarningsQuery,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import type {Context} from 'hono';
import {ms} from 'itty-time';

const rateLimit = (bucket: string, limit: number, windowMs: number): RouteRateLimitConfig =>
	({bucket, config: {limit, windowMs}}) as RouteRateLimitConfig;

const READ_LIMIT = rateLimit('soverix:automation:read', 60, ms('10 seconds'));
const WRITE_LIMIT = rateLimit('soverix:automation:update::guild_id', 10, ms('1 minute'));
const TEST_LIMIT = rateLimit('soverix:automation:test::guild_id', 6, ms('1 minute'));
const WORD_TEST_LIMIT = rateLimit('soverix:automation:word-test::guild_id', 30, ms('1 minute'));
const WARNINGS_LIMIT = rateLimit('soverix:automation:warnings', 60, ms('10 seconds'));
const WARNINGS_RESET_LIMIT = rateLimit('soverix:automation:warnings-reset::guild_id', 30, ms('1 minute'));
const TEST_DELETE_LIMIT = rateLimit('soverix:automation:test-delete::guild_id', 20, ms('1 minute'));

async function requirePermission(ctx: Context<HonoEnv>, guildId: GuildID, permission: bigint): Promise<void> {
	const {checkPermission} = await ctx.get('guildService').getGuildAuthenticated({userId: ctx.get('user').id, guildId});
	await checkPermission(permission);
}

async function requireAccess(
	ctx: Context<HonoEnv>,
	guildId: GuildID,
	key: SoverixCaseAccessKey,
): Promise<SoverixGuildAuth> {
	const userId = ctx.get('user').id;
	const auth = await ctx.get('guildService').getGuildAuthenticated({userId, guildId});
	await requireSoverixCaseAccess(auth, guildId, userId, key);
	return auth;
}

const requireManageGuild = (ctx: Context<HonoEnv>, guildId: GuildID) =>
	requirePermission(ctx, guildId, Permissions.MANAGE_GUILD);

/* No OpenAPI() metadata on purpose: openapi.json stays identical to upstream. */
export function SoverixAutomationController(app: HonoApp) {
	app.get('/soverix/automation/config', RateLimitMiddleware(READ_LIMIT), LoginRequired, async (ctx) =>
		ctx.json({
			enabled: await automation.isEnabled(),
			word_filter: await wordFilters.isSwitchedOn(),
			auto_role: await autoRoles.isSwitchedOn(),
			protection: await protections.isSwitchedOn(),
			case_log: await caseLog.isSwitchedOn(),
			sender: await getSoverixSender(),
		}),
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
		'/guilds/:guild_id/soverix-automation/auto-role',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await assertSoverixAutoRoleEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			return ctx.json(await mapSoverixAutoRole(guildId, await autoRoles.getGuild(guildId)));
		},
	);
	app.put(
		'/guilds/:guild_id/soverix-automation/auto-role',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixAutoRoleUpdateRequest),
		async (ctx) => {
			await assertSoverixAutoRoleEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			await requirePermission(ctx, guildId, Permissions.MANAGE_ROLES);
			const row = await ctx
				.get('guildService')
				.withUpdateLock(guildId, () => updateSoverixAutoRole(guildId, ctx.get('user').id, ctx.req.valid('json')));
			return ctx.json(await mapSoverixAutoRole(guildId, row));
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
			const auth = await ctx.get('guildService').getGuildAuthenticated({userId, guildId});
			await auth.checkPermission(Permissions.MANAGE_GUILD);
			const settings = await ctx.get('guildService').withUpdateLock(guildId, () =>
				updateSoverixWordFilter(
					guildId,
					userId,
					ctx.req.valid('json'),
					() => auth.hasPermission(Permissions.MODERATE_MEMBERS),
					async () => (await getSoverixCaseAccess(auth, guildId, userId)).manage,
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
	app.get(
		'/guilds/:guild_id/soverix-automation/protection',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await assertSoverixProtectionEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			return ctx.json(await mapSoverixProtection(guildId, await getSoverixProtection(guildId)));
		},
	);
	app.put(
		'/guilds/:guild_id/soverix-automation/protection',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixProtectionUpdateRequest),
		async (ctx) => {
			await assertSoverixProtectionEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			const userId = ctx.get('user').id;
			const {checkPermission, hasPermission} = await ctx.get('guildService').getGuildAuthenticated({userId, guildId});
			await checkPermission(Permissions.MANAGE_GUILD);
			const settings = await ctx
				.get('guildService')
				.withUpdateLock(guildId, () =>
					updateSoverixProtection(guildId, userId, ctx.req.valid('json'), () =>
						hasPermission(Permissions.MODERATE_MEMBERS),
					),
				);
			return ctx.json(await mapSoverixProtection(guildId, settings));
		},
	);
	app.post(
		'/guilds/:guild_id/soverix-automation/protection/test',
		RateLimitMiddleware(WORD_TEST_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixProtectionTestRequest),
		async (ctx) => {
			await assertSoverixProtectionEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireManageGuild(ctx, guildId);
			return ctx.json(await testSoverixProtection(guildId, ctx.req.valid('json')));
		},
	);
	// The warnings belong to the moderators: they need no access to the settings. See SoverixCaseAccess.
	app.get(
		'/guilds/:guild_id/soverix-automation/word-filter/warnings',
		RateLimitMiddleware(WARNINGS_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('query', SoverixWordFilterWarningsQuery),
		async (ctx) => {
			await assertSoverixWarningsEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			await requireAccess(ctx, guildId, 'view');
			const {escalation} = await getSoverixWordFilter(guildId);
			return ctx.json(await listSoverixWarnings(guildId, ctx.req.valid('query').page, escalation));
		},
	);
	// Ending a timeout is the member update of upstream. This only tells whether that would be allowed.
	app.get(
		'/guilds/:guild_id/soverix-automation/word-filter/timeouts',
		RateLimitMiddleware(WARNINGS_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('query', SoverixWordFilterWarningsQuery),
		async (ctx) => {
			await assertSoverixWarningsEnabled();
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			const userId = ctx.get('user').id;
			const auth = await requireAccess(ctx, guildId, 'view');
			const mayTimeOut = await auth.hasPermission(Permissions.MODERATE_MEMBERS);
			const canRemove = async (targetId: UserID) => {
				if (!mayTimeOut || targetId === userId) return false;
				const permissions = await getGatewayService().getUserPermissions({guildId, userId: targetId});
				if ((permissions & Permissions.ADMINISTRATOR) !== 0n) return false;
				return await auth.checkTargetMember(targetId).then(
					() => true,
					(error) => {
						if (error instanceof MissingPermissionsError) return false;
						throw error;
					},
				);
			};
			return ctx.json(await listSoverixTimeouts(guildId, ctx.req.valid('query').page, canRemove));
		},
	);
	app.get(
		'/guilds/:guild_id/soverix-automation/word-filter/warnings/:user_id',
		RateLimitMiddleware(WARNINGS_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdUserIdParam),
		async (ctx) => {
			await assertSoverixWarningsEnabled();
			const {guild_id, user_id} = ctx.req.valid('param');
			const guildId = createGuildID(guild_id);
			await requireAccess(ctx, guildId, 'view');
			const {escalation} = await getSoverixWordFilter(guildId);
			return ctx.json(await getSoverixMemberWarnings(guildId, createUserID(user_id), escalation));
		},
	);
	app.delete(
		'/guilds/:guild_id/soverix-automation/word-filter/warnings/:user_id',
		RateLimitMiddleware(WARNINGS_RESET_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdUserIdParam),
		async (ctx) => {
			await assertSoverixWarningsEnabled();
			const {guild_id, user_id} = ctx.req.valid('param');
			const guildId = createGuildID(guild_id);
			const userId = ctx.get('user').id;
			const targetId = createUserID(user_id);
			const auth = await requireAccess(ctx, guildId, 'manage');
			// The owner may clear their own ones too.
			const isOwner = isSoverixGuildOwner(auth, userId);
			if (!isOwner && !(await isBelowInSoverixCases(auth, guildId, userId, targetId))) {
				throw wordFilterResetForbiddenError();
			}
			const {escalation} = await getSoverixWordFilter(guildId);
			const cleared = await resetSoverixWarnings(guildId, userId, targetId, escalation);
			return ctx.json({cleared});
		},
	);
}
