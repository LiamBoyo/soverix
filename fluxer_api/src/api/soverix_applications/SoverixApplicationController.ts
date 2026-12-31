// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID, createUserID, type GuildID} from '@app/api/BrandedTypes';
import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware, type RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import {requireSoverixReviewAccess} from '@app/api/soverix_applications/SoverixApplicationAccess';
import {applicationsDisabledError} from '@app/api/soverix_applications/SoverixApplicationErrors';
import {getSoverixForm} from '@app/api/soverix_applications/SoverixApplicationForm';
import {dropSoverixOffer} from '@app/api/soverix_applications/SoverixApplicationOffers';
import {soverixApplicationRepository as applications} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {
	decideSoverixApplication,
	listSoverixApplications,
	type SoverixReviewer,
} from '@app/api/soverix_applications/SoverixApplicationReview';
import {
	joinWithSoverixApplication,
	listOwnSoverixApplications,
	type SoverixApplicantRequest,
	submitSoverixApplication,
	withdrawSoverixApplication,
} from '@app/api/soverix_applications/SoverixApplicationService';
import {
	getSoverixApplicationSettings,
	updateSoverixApplicationSettings,
} from '@app/api/soverix_applications/SoverixApplicationSettings';
import type {HonoApp, HonoEnv} from '@app/api/types/HonoEnv';
import {tierContextFrom} from '@app/api/user/AccountTier';
import {getRequestClientIp} from '@app/api/utils/RequestClientIp';
import {Validator} from '@app/api/Validator';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {GuildIdParam, GuildIdUserIdParam} from '@fluxer/schema/src/domains/common/CommonParamSchemas';
import {
	SoverixApplicationDecisionRequest,
	SoverixApplicationFormQuery,
	SoverixApplicationListQuery,
	SoverixApplicationSettingsRequest,
	SoverixApplicationSubmitRequest,
} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';
import type {Context} from 'hono';
import {ms} from 'itty-time';

const rateLimit = (bucket: string, limit: number, windowMs: number): RouteRateLimitConfig =>
	({bucket, config: {limit, windowMs}}) as RouteRateLimitConfig;

const READ_LIMIT = rateLimit('soverix:applications:read', 60, ms('10 seconds'));
const FORM_LIMIT = rateLimit('soverix:applications:form', 30, ms('1 minute'));
const SUBMIT_LIMIT = rateLimit('soverix:applications:submit', 10, ms('5 minutes'));
const OWN_LIMIT = rateLimit('soverix:applications:own', 20, ms('1 minute'));
const DECIDE_LIMIT = rateLimit('soverix:applications:decide::guild_id', 60, ms('1 minute'));
const WRITE_LIMIT = rateLimit('soverix:applications:update::guild_id', 20, ms('1 minute'));

const applicant = (ctx: Context<HonoEnv>): SoverixApplicantRequest => ({
	user: ctx.get('user'),
	inviteService: ctx.get('inviteService'),
	guildService: ctx.get('guildService'),
	requestCache: ctx.get('requestCache'),
	tierContext: tierContextFrom(ctx),
	ip: getRequestClientIp(ctx),
});

const authenticate = async (ctx: Context<HonoEnv>, guildId: GuildID) =>
	await ctx.get('guildService').getGuildAuthenticated({userId: ctx.get('user').id, guildId});

async function requireReviewer(ctx: Context<HonoEnv>, guildId: GuildID): Promise<SoverixReviewer> {
	if (!(await applications.isEnabled())) throw applicationsDisabledError();
	const userId = ctx.get('user').id;
	const auth = await authenticate(ctx, guildId);
	return {
		auth,
		guildId,
		userId,
		access: await requireSoverixReviewAccess(auth, guildId, userId),
		guildService: ctx.get('guildService'),
		requestCache: ctx.get('requestCache'),
	};
}

/* No OpenAPI() metadata on purpose: openapi.json stays identical to upstream. */
export function SoverixApplicationController(app: HonoApp) {
	// Also while the instance has them turned off: people can still read and withdraw what they sent.
	app.get(
		'/users/@me/soverix-applications',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		async (ctx) => ctx.json(await listOwnSoverixApplications(ctx.get('guildService'), ctx.get('user').id)),
	);
	app.delete(
		'/users/@me/soverix-applications/:guild_id',
		RateLimitMiddleware(OWN_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) =>
			ctx.json(await withdrawSoverixApplication(ctx.get('user').id, createGuildID(ctx.req.valid('param').guild_id))),
	);
	app.post(
		'/users/@me/soverix-applications/:guild_id/join',
		RateLimitMiddleware(OWN_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await joinWithSoverixApplication(applicant(ctx), createGuildID(ctx.req.valid('param').guild_id));
			return ctx.body(null, 204);
		},
	);
	app.delete(
		'/users/@me/soverix-applications/:guild_id/offer',
		RateLimitMiddleware(OWN_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			await dropSoverixOffer(ctx.get('user').id, createGuildID(ctx.req.valid('param').guild_id));
			return ctx.body(null, 204);
		},
	);
	app.get(
		'/soverix/applications/form',
		RateLimitMiddleware(FORM_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('query', SoverixApplicationFormQuery),
		async (ctx) => {
			const {invite, guild_id: guildId} = ctx.req.valid('query');
			return ctx.json(
				await getSoverixForm(ctx.get('inviteService'), ctx.get('user'), {
					invite,
					...(guildId !== undefined && {guildId: createGuildID(guildId)}),
				}),
			);
		},
	);
	app.post(
		'/soverix/applications',
		RateLimitMiddleware(SUBMIT_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('json', SoverixApplicationSubmitRequest),
		async (ctx) => ctx.json(await submitSoverixApplication(applicant(ctx), ctx.req.valid('json'))),
	);
	app.get(
		'/guilds/:guild_id/soverix-applications',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('query', SoverixApplicationListQuery),
		async (ctx) => {
			const reviewer = await requireReviewer(ctx, createGuildID(ctx.req.valid('param').guild_id));
			return ctx.json(await listSoverixApplications(reviewer, ctx.req.valid('query')));
		},
	);
	// Also while the instance has them turned off: the owner has to be able to open the community again.
	app.get(
		'/guilds/:guild_id/soverix-applications/settings',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		async (ctx) => {
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			const auth = await authenticate(ctx, guildId);
			await auth.checkPermission(Permissions.MANAGE_GUILD);
			return ctx.json(await getSoverixApplicationSettings(auth, guildId, ctx.get('user').id));
		},
	);
	app.put(
		'/guilds/:guild_id/soverix-applications/settings',
		RateLimitMiddleware(WRITE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdParam),
		Validator('json', SoverixApplicationSettingsRequest),
		async (ctx) => {
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			const userId = ctx.get('user').id;
			const auth = await authenticate(ctx, guildId);
			await auth.checkPermission(Permissions.MANAGE_GUILD);
			await ctx
				.get('guildService')
				.withUpdateLock(guildId, () => updateSoverixApplicationSettings(auth, guildId, userId, ctx.req.valid('json')));
			return ctx.json(await getSoverixApplicationSettings(auth, guildId, userId));
		},
	);
	app.post(
		'/guilds/:guild_id/soverix-applications/:user_id/decision',
		RateLimitMiddleware(DECIDE_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		Validator('param', GuildIdUserIdParam),
		Validator('json', SoverixApplicationDecisionRequest),
		async (ctx) => {
			const {guild_id, user_id} = ctx.req.valid('param');
			const reviewer = await requireReviewer(ctx, createGuildID(guild_id));
			return ctx.json(await decideSoverixApplication(reviewer, createUserID(user_id), ctx.req.valid('json')));
		},
	);
}
