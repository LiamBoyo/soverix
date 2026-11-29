// SPDX-License-Identifier: AGPL-3.0-or-later

import {createApp} from '../../src/App.ts';
import {AuthService} from '../../src/auth/AuthService.ts';
import {loadConfig, type SocialConfig} from '../../src/Config.ts';
import {CommentService} from '../../src/comments/CommentService.ts';
import {runMigrations} from '../../src/db/Migrations.ts';
import {silentLogger} from '../../src/Logger.ts';
import {MediaService} from '../../src/media/MediaService.ts';
import {MediaSigner} from '../../src/media/MediaSigner.ts';
import {MemoryMediaStorage} from '../../src/media/MediaStorage.ts';
import {ModerationService} from '../../src/moderation/ModerationService.ts';
import {PermissionService} from '../../src/moderation/PermissionService.ts';
import {SettingsService} from '../../src/moderation/SettingsService.ts';
import {PollService} from '../../src/polls/PollService.ts';
import {PostService} from '../../src/posts/PostService.ts';
import {RateLimiter} from '../../src/RateLimiter.ts';
import {SnowflakeGenerator} from '../../src/Snowflake.ts';
import {FakeFluxer} from './FakeFluxer.ts';
import {PgliteDatabase} from './PgliteDatabase.ts';

export const BASE_ENV: Record<string, string> = {
	SOCIAL_DATABASE_URL: 'postgres://unused',
	SOCIAL_MEDIA_SIGNING_SECRET: 'test-secret-test-secret-test-secret-0123',
	SOCIAL_S3_ENDPOINT: 'http://seaweedfs:8333',
	SOCIAL_S3_ACCESS_KEY_ID: 'test',
	SOCIAL_S3_SECRET_ACCESS_KEY: 'test',
	// No caching by default so relationship changes apply to the very next request.
	SOCIAL_AUTH_CACHE_TTL_SECONDS: '0',
	SOCIAL_RELATIONSHIP_CACHE_TTL_SECONDS: '0',
	SOCIAL_NEGATIVE_AUTH_CACHE_TTL_SECONDS: '0',
	// Every harness request comes from the same documentation address; tests that exercise the
	// per-IP limits lower these again.
	SOCIAL_RATE_IP_REQUESTS_PER_MINUTE: '100000',
	SOCIAL_RATE_IP_AUTH_LOOKUPS_PER_MINUTE: '10000',
};

/** What the edge puts on every request: the user's IP (a documentation address here). */
export const CLIENT_IP_HEADER_VALUE = '203.0.113.7, 172.18.0.1';

export interface Harness {
	readonly config: SocialConfig;
	readonly db: PgliteDatabase;
	readonly fluxer: FakeFluxer;
	readonly storage: MemoryMediaStorage;
	readonly media: MediaService;
	readonly clock: {now: number};
	call(
		token: string | null,
		method: string,
		path: string,
		body?: unknown,
		headers?: Record<string, string>,
	): Promise<Response>;
	json<T = any>(token: string | null, method: string, path: string, body?: unknown): Promise<{status: number; body: T}>;
	upload(token: string, bytes: Uint8Array, filename?: string): Promise<{status: number; body: any}>;
	reset(): Promise<void>;
}

const TABLES = [
	'comments',
	'post_likes',
	'post_media',
	'post_revisions',
	'poll_votes',
	'poll_options',
	'posts',
	'polls',
	'user_blocks',
	'reports',
	'mod_actions',
	'user_permissions',
	'user_preferences',
	'social_settings',
	'known_staff',
];

export async function createHarness(env: Record<string, string> = {}): Promise<Harness> {
	const config = loadConfig({...BASE_ENV, ...env});
	const db = new PgliteDatabase();
	await runMigrations(db);
	const fluxer = new FakeFluxer();
	const storage = new MemoryMediaStorage();
	const clock = {now: Date.now()};
	const now = () => clock.now;

	const ids = new SnowflakeGenerator(0);
	const signer = new MediaSigner(config.media.signingSecret, config.media.urlTtlSeconds, now);
	const rateLimiter = new RateLimiter(config.rateLimits, now);
	const auth = new AuthService(db, fluxer, {
		authTtlMs: config.cache.authTtlMs,
		relationshipTtlMs: config.cache.relationshipTtlMs,
		negativeAuthTtlMs: config.cache.negativeAuthTtlMs,
		betaUserIds: config.betaUserIds,
		adminUserIds: config.adminUserIds,
		rateLimiter,
		now,
	});
	const posts = new PostService(db, ids, signer, rateLimiter, config.limits, new PollService(ids, config.limits, now));
	const comments = new CommentService(db, ids, posts, rateLimiter, config.limits);
	const media = new MediaService(db, ids, storage, signer, rateLimiter, config.limits, config.media, silentLogger);
	const permissions = new PermissionService(db, now, config.adminUserIds);
	const settings = new SettingsService(db, config.limits, config.rateLimits);
	await settings.load();
	const moderation = new ModerationService(db, ids, posts, comments, permissions, settings, signer, rateLimiter, now);
	const app = createApp({
		config,
		db,
		auth,
		posts,
		comments,
		permissions,
		moderation,
		media,
		signer,
		rateLimiter,
		logger: silentLogger,
		now,
	});

	// Like the edge, every request carries the client IP header unless a test sets it itself.
	const withClientIp = (headers: Record<string, string>): Record<string, string> => {
		const has = Object.keys(headers).some((name) => name.toLowerCase() === config.clientIpHeader);
		return has ? {...headers} : {...headers, [config.clientIpHeader]: CLIENT_IP_HEADER_VALUE};
	};

	const call: Harness['call'] = async (token, method, path, body, headers = {}) => {
		const init: RequestInit = {method, headers: withClientIp(headers)};
		if (token !== null) {
			(init.headers as Record<string, string>).Authorization = token;
		}
		if (body !== undefined) {
			(init.headers as Record<string, string>)['Content-Type'] = 'application/json';
			init.body = typeof body === 'string' ? body : JSON.stringify(body);
		}
		return await app.request(path, init);
	};

	return {
		config,
		db,
		fluxer,
		storage,
		media,
		clock,
		call,
		json: async (token, method, path, body) => {
			const response = await call(token, method, path, body);
			const text = await response.text();
			return {status: response.status, body: text.length > 0 ? JSON.parse(text) : null};
		},
		upload: async (token, bytes, filename = 'image.png') => {
			const form = new FormData();
			form.append('file', new Blob([bytes as Uint8Array<ArrayBuffer>]), filename);
			const response = await app.request('/v1/media', {
				method: 'POST',
				headers: withClientIp({Authorization: token}),
				body: form,
			});
			return {status: response.status, body: await response.json()};
		},
		reset: async () => {
			// mod_actions is append-only (migration 5); tests empty it with the trigger off.
			await db.exec(`ALTER TABLE mod_actions DISABLE TRIGGER mod_actions_no_truncate;
				TRUNCATE ${TABLES.join(', ')};
				ALTER TABLE mod_actions ENABLE TRIGGER mod_actions_no_truncate`);
		},
	};
}

let nextUser = 0n;

/** Creates fresh users (unique snowflake-shaped ids) and returns their ids and tokens by name. */
export function users<const N extends string>(
	h: Harness,
	names: ReadonlyArray<N>,
	options: {staff?: ReadonlyArray<N>} = {},
): Record<N, {id: string; token: string}> {
	const out = {} as Record<N, {id: string; token: string}>;
	for (const name of names) {
		out[name] = newUser(h, {staff: options.staff?.includes(name)});
	}
	return out;
}

export function newUser(h: Harness, options: {staff?: boolean} = {}): {id: string; token: string} {
	nextUser += 1n;
	const id = String(100_000_000_000_000_000n + nextUser);
	return {id, token: h.fluxer.addUser(id, {staff: options.staff ?? false})};
}
