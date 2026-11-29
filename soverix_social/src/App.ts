// SPDX-License-Identifier: AGPL-3.0-or-later

import {type Context, Hono} from 'hono';
import {bodyLimit} from 'hono/body-limit';
import {cors} from 'hono/cors';
import {z} from 'zod';
import type {AuthService, Viewer} from './auth/AuthService.ts';
import {POST_MAX_LENGTH_CEILING, type SocialConfig} from './Config.ts';
import type {CommentService} from './comments/CommentService.ts';
import type {Database} from './db/Database.ts';
import {errorForLog} from './ErrorLog.ts';
import {Errors, SocialError} from './Errors.ts';
import type {Logger} from './Logger.ts';
import {ACCEPTED_IMAGE_TYPES} from './media/ImageProcessor.ts';
import type {MediaService} from './media/MediaService.ts';
import type {MediaSigner} from './media/MediaSigner.ts';
import type {ModerationService} from './moderation/ModerationService.ts';
import type {PermissionService} from './moderation/PermissionService.ts';
import {POLL_MAX_OPTIONS, POLL_MIN_OPTIONS} from './polls/PollService.ts';
import type {PostService} from './posts/PostService.ts';
import {clientIpKey, type RateLimiter} from './RateLimiter.ts';
import {isSnowflake} from './Snowflake.ts';

export interface AppDependencies {
	readonly config: Pick<SocialConfig, 'allowedOrigins' | 'limits' | 'clientIpHeader' | 'cache'>;
	readonly db: Database;
	readonly auth: AuthService;
	readonly posts: PostService;
	readonly comments: CommentService;
	readonly permissions: PermissionService;
	readonly moderation: ModerationService;
	readonly media: MediaService;
	readonly signer: MediaSigner;
	/** Applies the per-IP `ip_request` limit to every /v1 request. */
	readonly rateLimiter: RateLimiter;
	readonly logger: Logger;
	readonly now?: () => number;
}

type AppEnv = {Variables: {viewer: Viewer}};

const JSON_BODY_LIMIT = 64 * 1024;
const MULTIPART_OVERHEAD = 64 * 1024;

const SnowflakeString = z.string().refine(isSnowflake, 'Expected a snowflake id');

const PollBody = z
	.object({
		// The count (2-10) and the lengths are checked by PollService for clearer errors.
		options: z.array(z.string().max(1000)).max(50),
		multiple_choice: z.boolean().default(false),
		show_voters: z.boolean().default(false),
		ends_at: z.iso.datetime({offset: true}).nullable().default(null),
	})
	.strict();

function pollInput(poll: z.infer<typeof PollBody>) {
	return {
		options: poll.options,
		multipleChoice: poll.multiple_choice,
		showVoters: poll.show_voters,
		endsAt: poll.ends_at,
	};
}

const VoteBody = z.object({option_ids: z.array(SnowflakeString).max(50)}).strict();

const VotersQuery = z.object({
	option_id: SnowflakeString,
	limit: z.coerce.number().int().min(1).max(100).default(50),
	offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

const CreatePostBody = z
	.object({
		body: z
			.string()
			.max(POST_MAX_LENGTH_CEILING * 4)
			.default(''),
		media_ids: z.array(SnowflakeString).max(50).default([]),
		comment_policy: z.enum(['everyone', 'friends', 'nobody']).default('everyone'),
		poll: PollBody.nullable().default(null),
		// `public` (Everyone) needs a right (admins, or granted on the admin page); others are rejected.
		visibility: z.enum(['friends', 'public']).default('friends'),
	})
	.strict();

const EditPostBody = z
	.object({
		body: z
			.string()
			.max(POST_MAX_LENGTH_CEILING * 4)
			.optional(),
		media_ids: z.array(SnowflakeString).max(50).optional(),
		comment_policy: z.enum(['everyone', 'friends', 'nobody']).optional(),
		poll: PollBody.optional(),
	})
	.strict()
	.refine(
		(value) =>
			value.body !== undefined ||
			value.media_ids !== undefined ||
			value.comment_policy !== undefined ||
			value.poll !== undefined,
		'Nothing to change: send body, media_ids, comment_policy or poll',
	);

const CreateCommentBody = z
	.object({
		body: z.string().max(POST_MAX_LENGTH_CEILING * 4),
		parent_id: SnowflakeString.nullable().default(null),
	})
	.strict();

const PageQuery = z.object({
	before: SnowflakeString.optional(),
	limit: z.coerce.number().int().min(1).max(50).default(20),
});

const FeedQuery = PageQuery.extend({
	sort: z.literal('latest', {error: 'Only sort=latest is available in phase 1'}).default('latest'),
	// Older clients send no scope and keep the friends feed.
	scope: z.enum(['everyone', 'friends']).default('friends'),
});

const PreferencesBody = z.object({default_feed: z.enum(['everyone', 'friends'])}).strict();

const ReportBody = z
	.object({
		target_type: z.enum(['post', 'comment']),
		target_id: SnowflakeString,
		reason: z.enum(['nsfw', 'spam', 'harassment', 'other']),
		note: z.string().max(4000).nullable().default(null),
	})
	.strict();

const ReportsQuery = z.object({
	status: z.enum(['open', 'resolved', 'dismissed']).default('open'),
	before: SnowflakeString.optional(),
	limit: z.coerce.number().int().min(1).max(100).default(50),
});

const HandleReportBody = z
	.object({
		status: z.enum(['resolved', 'dismissed']),
		resolution: z.string().max(4000).nullable().default(null),
	})
	.strict();

const ModDeleteBody = z.object({reason: z.string().max(4000).nullable().default(null)}).strict();

const ModUserBody = z
	.object({
		can_post_public: z.boolean().optional(),
		ban: z
			.object({duration: z.enum(['1d', '7d', '30d', 'permanent']), reason: z.string().max(4000)})
			.strict()
			.nullable()
			.optional(),
		// With can_post_public: false. Default true: the user's public posts become friends posts.
		demote_public_posts: z.boolean().optional(),
	})
	.strict()
	.refine((value) => value.can_post_public !== undefined || value.ban !== undefined, 'Nothing to change');

const ModSettingsBody = z.object({values: z.record(z.string(), z.number().int().nullable())}).strict();

const MOD_ACTIONS = [
	'delete_post',
	'delete_comment',
	'grant_public',
	'revoke_public',
	'ban',
	'ban_denied',
	'unban',
	'update_settings',
	'resolve_report',
	'dismiss_report',
] as const;

const ActionsQuery = z.object({
	before: SnowflakeString.optional(),
	limit: z.coerce.number().int().min(1).max(100).default(50),
	// Comma-separated list of action names; empty or missing means all.
	action: z
		.string()
		.max(500)
		.optional()
		.transform((value) => (value ? value.split(',').filter((name) => name.length > 0) : []))
		.pipe(z.array(z.enum(MOD_ACTIONS))),
	actor_id: SnowflakeString.optional(),
});

const CommentQuery = z.object({
	parent_id: SnowflakeString.optional(),
	after: SnowflakeString.optional(),
	limit: z.coerce.number().int().min(1).max(100).default(50),
});

const LikersQuery = z.object({
	limit: z.coerce.number().int().min(1).max(100).default(50),
	offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

function parseWith<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
	const result = schema.safeParse(input);
	if (!result.success) {
		const issue = result.error.issues[0];
		throw Errors.validation(issue.message, {field: issue.path.join('.') || null});
	}
	return result.data;
}

async function readJson(c: Context): Promise<unknown> {
	try {
		return await c.req.json();
	} catch {
		throw Errors.validation('The request body must be valid JSON');
	}
}

function idParam(c: Context, name: string, notFound: () => SocialError): string {
	const value = c.req.param(name) ?? '';
	if (!isSnowflake(value)) {
		throw notFound();
	}
	return value;
}

export function createApp(deps: AppDependencies): Hono<AppEnv> {
	const now = deps.now ?? Date.now;
	const app = new Hono<AppEnv>();
	const allowedOrigins = new Set(deps.config.allowedOrigins);

	app.use(
		'*',
		cors({
			origin: (origin) => (allowedOrigins.has(origin) ? origin : null),
			allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
			allowHeaders: ['Authorization', 'Content-Type'],
			exposeHeaders: ['Retry-After'],
			credentials: false,
			maxAge: 600,
		}),
	);

	app.onError((error, c) => {
		if (error instanceof SocialError) {
			if (error.status === 429 && typeof error.extra.retry_after === 'number') {
				c.header('Retry-After', String(error.extra.retry_after));
			}
			return c.json({code: error.code, message: error.message, ...error.extra}, error.status);
		}
		// No values from the database or the request end up in the log (errorForLog).
		deps.logger.error('unhandled error', {path: c.req.routePath, ...errorForLog(error)});
		return c.json({code: 'INTERNAL_ERROR', message: 'Something went wrong'}, 500);
	});

	app.notFound((c) => c.json({code: 'NOT_FOUND', message: 'Unknown route'}, 404));

	// Before anything else under /v1, the public routes (config, signed media) included. CORS
	// preflights are answered by the cors middleware above and never get here.
	app.use('/v1/*', async (c, next) => {
		deps.rateLimiter.consume('ip_request', clientIpKey(c.req.header(deps.config.clientIpHeader)));
		await next();
	});

	app.get('/_health', (c) => c.text('OK'));
	app.get('/_health/ready', async (c) => {
		await deps.db.query('SELECT 1');
		return c.text('OK');
	});

	// Public: limits the client needs before the user starts typing, and whether this user may use
	// Social at all. With a token it answers for that user; without one it only says whether a beta
	// allow-list is active.
	app.get('/v1/config', async (c) => {
		let enabled = !deps.auth.restricted;
		if (deps.auth.restricted) {
			try {
				const userId = await deps.auth.resolveUserId(
					c.req.header('Authorization'),
					c.req.header(deps.config.clientIpHeader),
				);
				enabled = userId !== null && deps.auth.isAllowed(userId);
			} catch (error) {
				if (!(error instanceof SocialError) || error.status !== 403) {
					throw error;
				}
				enabled = false;
			}
		}
		c.header('Cache-Control', 'private, no-store');
		c.header('Vary', 'Authorization');
		return c.json({
			enabled,
			beta: deps.auth.restricted,
			post_max_length: deps.config.limits.postMaxLength,
			comment_max_length: deps.config.limits.commentMaxLength,
			max_media_per_post: deps.config.limits.maxMediaPerPost,
			max_revisions_per_post: deps.config.limits.maxRevisionsPerPost,
			max_image_bytes: deps.config.limits.maxImageBytes,
			accepted_image_types: ACCEPTED_IMAGE_TYPES,
			visibilities: ['friends', 'public'],
			feed_scopes: ['everyone', 'friends'],
			report_reasons: ['nsfw', 'spam', 'harassment', 'other'],
			comment_policies: ['everyone', 'friends', 'nobody'],
			poll: {
				min_options: POLL_MIN_OPTIONS,
				max_options: POLL_MAX_OPTIONS,
				option_max_length: deps.config.limits.pollOptionMaxLength,
				min_duration_seconds: deps.config.limits.pollMinDurationSeconds,
				max_duration_seconds: deps.config.limits.pollMaxDurationSeconds,
			},
			feed_sorts: ['latest'],
		});
	});

	// Signed media links are opened by <img>, which cannot send Authorization headers.
	app.get('/v1/media/:mediaId', async (c) => {
		const mediaId = idParam(c, 'mediaId', Errors.mediaNotFound);
		const signature = deps.signer.verify(mediaId, c.req.query('exp'), c.req.query('sig'));
		if (!signature.ok) {
			throw Errors.mediaNotFound();
		}
		const media = await deps.media.read(mediaId);
		const maxAge = Math.max(0, signature.exp - Math.floor(now() / 1000));
		return c.body(media.bytes as Uint8Array<ArrayBuffer>, 200, {
			'Content-Type': media.mime,
			'Cache-Control': `private, max-age=${maxAge}, immutable`,
			'X-Content-Type-Options': 'nosniff',
			'Cross-Origin-Resource-Policy': 'cross-origin',
			'Content-Security-Policy': "default-src 'none'",
		});
	});

	app.use('/v1/*', async (c, next) => {
		c.set(
			'viewer',
			await deps.auth.authenticate(c.req.header('Authorization'), c.req.header(deps.config.clientIpHeader)),
		);
		await next();
	});

	const jsonLimit = bodyLimit({
		maxSize: JSON_BODY_LIMIT,
		onError: () => {
			throw Errors.tooLarge('The request body is too large');
		},
	});

	app.get('/v1/feed', async (c) => {
		const query = parseWith(FeedQuery, c.req.query());
		return c.json(
			await deps.posts.feed(c.get('viewer'), {before: query.before ?? null, limit: query.limit}, query.scope),
		);
	});

	app.get('/v1/users/:userId/posts', async (c) => {
		const userId = idParam(c, 'userId', () => Errors.validation('Unknown user id', {field: 'userId'}));
		const query = parseWith(PageQuery, c.req.query());
		return c.json(await deps.posts.wall(c.get('viewer'), userId, {before: query.before ?? null, limit: query.limit}));
	});

	app.post('/v1/posts', jsonLimit, async (c) => {
		const body = parseWith(CreatePostBody, await readJson(c));
		const viewer = c.get('viewer');
		await deps.permissions.assertCanWrite(viewer);
		if (body.visibility === 'public' && !(await deps.permissions.canPostPublic(viewer))) {
			throw Errors.publicPostingNotAllowed();
		}
		const post = await deps.posts.create(viewer, {
			visibility: body.visibility,
			body: body.body,
			mediaIds: body.media_ids,
			commentPolicy: body.comment_policy,
			poll: body.poll === null ? null : pollInput(body.poll),
		});
		return c.json(post, 201);
	});

	app.get('/v1/posts/:postId', async (c) => {
		const postId = idParam(c, 'postId', Errors.postUnavailable);
		return c.json(await deps.posts.get(c.get('viewer'), postId));
	});

	app.patch('/v1/posts/:postId', jsonLimit, async (c) => {
		const postId = idParam(c, 'postId', Errors.postUnavailable);
		const body = parseWith(EditPostBody, await readJson(c));
		const viewer = c.get('viewer');
		await deps.permissions.assertCanWrite(viewer);
		return c.json(
			await deps.posts.edit(viewer, postId, {
				canPostPublic: await deps.permissions.canPostPublic(viewer),
				body: body.body,
				mediaIds: body.media_ids,
				commentPolicy: body.comment_policy,
				poll: body.poll === undefined ? undefined : pollInput(body.poll),
			}),
		);
	});

	app.get('/v1/posts/:postId/revisions', async (c) => {
		const postId = idParam(c, 'postId', Errors.postUnavailable);
		return c.json(await deps.posts.revisions(c.get('viewer'), postId));
	});

	app.delete('/v1/posts/:postId', async (c) => {
		const postId = idParam(c, 'postId', Errors.postUnavailable);
		await deps.posts.delete(c.get('viewer'), postId);
		return c.body(null, 204);
	});

	app.put('/v1/posts/:postId/like', async (c) => {
		const postId = idParam(c, 'postId', Errors.postUnavailable);
		return c.json(await deps.posts.like(c.get('viewer'), postId));
	});

	app.delete('/v1/posts/:postId/like', async (c) => {
		const postId = idParam(c, 'postId', Errors.postUnavailable);
		return c.json(await deps.posts.unlike(c.get('viewer'), postId));
	});

	app.get('/v1/posts/:postId/likes', async (c) => {
		const postId = idParam(c, 'postId', Errors.postUnavailable);
		const query = parseWith(LikersQuery, c.req.query());
		return c.json(await deps.posts.likers(c.get('viewer'), postId, query));
	});

	app.get('/v1/posts/:postId/comments', async (c) => {
		const postId = idParam(c, 'postId', Errors.postUnavailable);
		const query = parseWith(CommentQuery, c.req.query());
		return c.json(
			await deps.comments.list(c.get('viewer'), postId, {
				parentId: query.parent_id ?? null,
				after: query.after ?? null,
				limit: query.limit,
			}),
		);
	});

	app.post('/v1/posts/:postId/comments', jsonLimit, async (c) => {
		const postId = idParam(c, 'postId', Errors.postUnavailable);
		const body = parseWith(CreateCommentBody, await readJson(c));
		await deps.permissions.assertCanWrite(c.get('viewer'));
		const comment = await deps.comments.create(c.get('viewer'), postId, {body: body.body, parentId: body.parent_id});
		return c.json(comment, 201);
	});

	app.delete('/v1/comments/:commentId', async (c) => {
		const commentId = idParam(c, 'commentId', Errors.commentNotFound);
		await deps.comments.delete(c.get('viewer'), commentId);
		return c.body(null, 204);
	});

	app.post('/v1/polls/:pollId/votes', jsonLimit, async (c) => {
		const pollId = idParam(c, 'pollId', Errors.postUnavailable);
		const body = parseWith(VoteBody, await readJson(c));
		return c.json(await deps.posts.vote(c.get('viewer'), pollId, body.option_ids));
	});

	app.delete('/v1/polls/:pollId/votes', async (c) => {
		const pollId = idParam(c, 'pollId', Errors.postUnavailable);
		return c.json(await deps.posts.unvote(c.get('viewer'), pollId));
	});

	app.get('/v1/polls/:pollId/votes', async (c) => {
		const pollId = idParam(c, 'pollId', Errors.postUnavailable);
		const query = parseWith(VotersQuery, c.req.query());
		return c.json(
			await deps.posts.pollVoters(c.get('viewer'), pollId, query.option_id, {limit: query.limit, offset: query.offset}),
		);
	});

	app.post('/v1/polls/:pollId/close', async (c) => {
		const pollId = idParam(c, 'pollId', Errors.postUnavailable);
		return c.json(await deps.posts.closePoll(c.get('viewer'), pollId));
	});

	// The viewer's own rights and preferences (admin, Everyone posting, posting ban, default feed).
	app.get('/v1/me', async (c) => c.json(await deps.permissions.me(c.get('viewer'))));

	app.get('/v1/settings/preferences', async (c) => c.json(await deps.permissions.preferences(c.get('viewer').userId)));

	app.put('/v1/settings/preferences', jsonLimit, async (c) => {
		const body = parseWith(PreferencesBody, await readJson(c));
		return c.json(await deps.permissions.setPreferences(c.get('viewer').userId, body));
	});

	app.post('/v1/reports', jsonLimit, async (c) => {
		const body = parseWith(ReportBody, await readJson(c));
		const report = await deps.moderation.report(c.get('viewer'), {
			targetType: body.target_type,
			targetId: body.target_id,
			reason: body.reason,
			note: body.note,
		});
		return c.json(report, 201);
	});

	// Admin page (Social admins: Fluxer staff or SOCIAL_ADMIN_USER_IDS). Everything else answers 403.
	app.use('/v1/mod/*', async (c, next) => {
		// A fresher staff flag than the general auth cache, so a revoked admin is out within seconds.
		const viewer = await deps.auth.authenticate(
			c.req.header('Authorization'),
			c.req.header(deps.config.clientIpHeader),
			{maxUserAgeMs: deps.config.cache.adminRecheckMs},
		);
		deps.moderation.assertAdmin(viewer);
		c.set('viewer', viewer);
		await next();
	});

	app.get('/v1/mod/reports', async (c) => {
		const query = parseWith(ReportsQuery, c.req.query());
		return c.json(
			await deps.moderation.listReports(c.get('viewer'), {
				status: query.status,
				before: query.before ?? null,
				limit: query.limit,
			}),
		);
	});

	app.patch('/v1/mod/reports/:reportId', jsonLimit, async (c) => {
		const reportId = idParam(c, 'reportId', Errors.reportNotFound);
		const body = parseWith(HandleReportBody, await readJson(c));
		return c.json(await deps.moderation.handleReport(c.get('viewer'), reportId, body));
	});

	app.post('/v1/mod/posts/:postId/delete', jsonLimit, async (c) => {
		const postId = idParam(c, 'postId', Errors.postUnavailable);
		const body = parseWith(ModDeleteBody, await readJson(c));
		await deps.moderation.deletePost(c.get('viewer'), postId, body.reason);
		return c.body(null, 204);
	});

	app.post('/v1/mod/comments/:commentId/delete', jsonLimit, async (c) => {
		const commentId = idParam(c, 'commentId', Errors.commentNotFound);
		const body = parseWith(ModDeleteBody, await readJson(c));
		await deps.moderation.deleteComment(c.get('viewer'), commentId, body.reason);
		return c.body(null, 204);
	});

	app.get('/v1/mod/users', async (c) => c.json({users: await deps.moderation.users(c.get('viewer'))}));

	app.get('/v1/mod/users/:userId', async (c) => {
		const userId = idParam(c, 'userId', () => Errors.validation('Unknown user id', {field: 'userId'}));
		return c.json(await deps.moderation.user(c.get('viewer'), userId));
	});

	app.put('/v1/mod/users/:userId', jsonLimit, async (c) => {
		const userId = idParam(c, 'userId', () => Errors.validation('Unknown user id', {field: 'userId'}));
		const body = parseWith(ModUserBody, await readJson(c));
		return c.json(
			await deps.moderation.updateUser(c.get('viewer'), userId, {
				canPostPublic: body.can_post_public,
				ban: body.ban,
				demotePublicPosts: body.demote_public_posts,
			}),
		);
	});

	app.get('/v1/mod/settings', async (c) => c.json({settings: await deps.moderation.listSettings(c.get('viewer'))}));

	app.patch('/v1/mod/settings', jsonLimit, async (c) => {
		const body = parseWith(ModSettingsBody, await readJson(c));
		return c.json({settings: await deps.moderation.updateSettings(c.get('viewer'), body.values)});
	});

	app.get('/v1/mod/actions', async (c) => {
		const query = parseWith(ActionsQuery, c.req.query());
		return c.json(
			await deps.moderation.actions(c.get('viewer'), {
				before: query.before ?? null,
				limit: query.limit,
				actions: query.action,
				actorId: query.actor_id ?? null,
			}),
		);
	});

	app.get('/v1/mod/actions/actors', async (c) => c.json({actors: await deps.moderation.actors(c.get('viewer'))}));

	app.post(
		'/v1/media',
		bodyLimit({
			maxSize: deps.config.limits.maxImageBytes + MULTIPART_OVERHEAD,
			onError: () => {
				throw Errors.tooLarge(`An image may be at most ${deps.config.limits.maxImageBytes} bytes`);
			},
		}),
		async (c) => {
			let form: Record<string, unknown>;
			try {
				form = await c.req.parseBody();
			} catch {
				throw Errors.validation('Expected a multipart/form-data body with a "file" field', {field: 'file'});
			}
			const file = form.file;
			if (!(file instanceof File)) {
				throw Errors.validation('Expected a multipart/form-data body with a "file" field', {field: 'file'});
			}
			// A banned user may not upload either (the images could not be posted anyway).
			await deps.permissions.assertCanWrite(c.get('viewer'));
			const media = await deps.media.upload(c.get('viewer'), new Uint8Array(await file.arrayBuffer()));
			return c.json(media, 201);
		},
	);

	return app;
}
