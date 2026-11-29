// SPDX-License-Identifier: AGPL-3.0-or-later

import {z} from 'zod';

export const POST_MAX_LENGTH_CEILING = 10_000;
export const COMMENT_MAX_LENGTH_CEILING = 4_000;
export const MEDIA_PER_POST_CEILING = 10;
export const IMAGE_BYTES_CEILING = 25 * 1024 * 1024;
/** Decoded pixels allowed per upload. 40 MP decodes to about 160 MB of RGBA, which still fits the 512 MB container. */
export const IMAGE_INPUT_PIXELS_DEFAULT = 40_000_000;
export const IMAGE_INPUT_PIXELS_CEILING = 100_000_000;

const intFromEnv = (fallback: number, min: number, max: number) =>
	z.coerce.number().int().min(min).max(max).default(fallback);

const booleanFromEnv = (fallback: boolean) =>
	z
		.enum(['true', 'false', '1', '0'])
		.default(fallback ? 'true' : 'false')
		.transform((value) => value === 'true' || value === '1');

const SNOWFLAKE_PATTERN = /^[1-9][0-9]{0,19}$/u;

// Comma or whitespace separated user ids. Empty means Social is open to everyone.
const userIdListFromEnv = z
	.string()
	.default('')
	.transform((value, ctx) => {
		const ids = value.split(/[\s,]+/u).filter((id) => id.length > 0);
		for (const id of ids) {
			if (!SNOWFLAKE_PATTERN.test(id)) {
				ctx.addIssue({code: 'custom', message: `"${id}" is not a user id`});
				return z.NEVER;
			}
		}
		return ids.length > 0 ? new Set(ids) : null;
	});

const ConfigSchema = z.object({
	SOCIAL_PORT: intFromEnv(8080, 1, 65_535),
	SOCIAL_HOST: z.string().min(1).default('0.0.0.0'),
	SOCIAL_DATABASE_URL: z.string().min(1),
	SOCIAL_FLUXER_API_URL: z.url().default('http://api:8080'),
	SOCIAL_ALLOWED_ORIGINS: z
		.string()
		.default('https://web.soverix.chat,fluxer-app://app')
		.transform((value) =>
			value
				.split(',')
				.map((origin) => origin.trim())
				.filter((origin) => origin.length > 0),
		),
	SOCIAL_SNOWFLAKE_WORKER_ID: intFromEnv(0, 0, 1023),
	SOCIAL_BETA_USER_IDS: userIdListFromEnv,
	// Social owners: admins regardless of the staff flag, cannot be banned from the UI, may ban and
	// unban admins. Also the way back in if the staff flag is lost.
	SOCIAL_ADMIN_USER_IDS: userIdListFromEnv,
	// How old the staff flag may be on /v1/mod requests (the rest use SOCIAL_AUTH_CACHE_TTL_SECONDS).
	SOCIAL_ADMIN_RECHECK_SECONDS: intFromEnv(15, 0, 600),
	// Must match the Fluxer API's FLUXER_CLIENT_IP_HEADER_NAME: the header the edge passes on with the
	// user's IP, which Social forwards unchanged when it calls the API on the user's behalf.
	SOCIAL_CLIENT_IP_HEADER: z
		.string()
		.trim()
		.regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/u, 'Expected an HTTP header name')
		.default('x-forwarded-for')
		.transform((value) => value.toLowerCase()),

	SOCIAL_POST_MAX_LENGTH: intFromEnv(2000, 1, POST_MAX_LENGTH_CEILING),
	SOCIAL_COMMENT_MAX_LENGTH: intFromEnv(1000, 1, COMMENT_MAX_LENGTH_CEILING),
	SOCIAL_MAX_MEDIA_PER_POST: intFromEnv(4, 0, MEDIA_PER_POST_CEILING),
	// Earlier versions kept per post; one more edit answers 409 EDIT_LIMIT_REACHED.
	SOCIAL_MAX_REVISIONS_PER_POST: intFromEnv(50, 1, 500),
	// Polls: 2-10 options is fixed by the spec; the rest is configurable.
	SOCIAL_POLL_OPTION_MAX_LENGTH: intFromEnv(80, 1, 200),
	SOCIAL_POLL_MIN_DURATION_SECONDS: intFromEnv(300, 60, 86_400),
	SOCIAL_POLL_MAX_DURATION_DAYS: intFromEnv(30, 1, 365),
	SOCIAL_MAX_IMAGE_BYTES: intFromEnv(10 * 1024 * 1024, 1024, IMAGE_BYTES_CEILING),
	SOCIAL_MAX_IMAGE_DIMENSION: intFromEnv(4096, 64, 16_384),
	SOCIAL_MAX_IMAGE_INPUT_PIXELS: intFromEnv(IMAGE_INPUT_PIXELS_DEFAULT, 1_000_000, IMAGE_INPUT_PIXELS_CEILING),
	// Uploads waiting for the (single) image worker; more than this answers 503 MEDIA_BUSY.
	SOCIAL_IMAGE_QUEUE_MAX_WAITING: intFromEnv(8, 0, 1000),

	SOCIAL_MEDIA_SIGNING_SECRET: z.string().min(32),
	// A signed link lives between 1x and 2x this; the ceiling keeps a leaked link short-lived (12 h at most).
	SOCIAL_MEDIA_URL_TTL_SECONDS: intFromEnv(3600, 60, 21_600),
	SOCIAL_MEDIA_ORPHAN_TTL_SECONDS: intFromEnv(3600, 60, 7 * 86_400),
	SOCIAL_MEDIA_CLEANUP_INTERVAL_SECONDS: intFromEnv(600, 10, 86_400),
	SOCIAL_DELETED_MEDIA_RETENTION_DAYS: intFromEnv(30, 0, 3650),

	SOCIAL_S3_ENDPOINT: z.url(),
	SOCIAL_S3_REGION: z.string().min(1).default('us-east-1'),
	SOCIAL_S3_BUCKET: z.string().min(3).default('soverix-social'),
	SOCIAL_S3_ACCESS_KEY_ID: z.string().min(1),
	SOCIAL_S3_SECRET_ACCESS_KEY: z.string().min(1),
	SOCIAL_S3_FORCE_PATH_STYLE: booleanFromEnv(true),
	SOCIAL_S3_CREATE_BUCKET: booleanFromEnv(true),

	SOCIAL_AUTH_CACHE_TTL_SECONDS: intFromEnv(60, 0, 600),
	SOCIAL_RELATIONSHIP_CACHE_TTL_SECONDS: intFromEnv(45, 0, 600),
	// Tokens the Soverix API rejected (401) or that belong to bots are answered from memory this long.
	SOCIAL_NEGATIVE_AUTH_CACHE_TTL_SECONDS: intFromEnv(300, 0, 3600),
	SOCIAL_FLUXER_TIMEOUT_MS: intFromEnv(5000, 100, 60_000),

	SOCIAL_RATE_POSTS_PER_HOUR: intFromEnv(30, 1, 10_000),
	SOCIAL_RATE_COMMENTS_PER_10_MINUTES: intFromEnv(60, 1, 10_000),
	SOCIAL_RATE_LIKES_PER_MINUTE: intFromEnv(120, 1, 10_000),
	SOCIAL_RATE_UPLOADS_PER_HOUR: intFromEnv(60, 1, 10_000),
	SOCIAL_RATE_EDITS_PER_HOUR: intFromEnv(60, 1, 10_000),
	SOCIAL_RATE_VOTES_PER_HOUR: intFromEnv(300, 1, 10_000),
	SOCIAL_RATE_REPORTS_PER_HOUR: intFromEnv(20, 1, 10_000),
	// Changing /v1/mod requests per admin.
	SOCIAL_RATE_MODERATION_PER_HOUR: intFromEnv(300, 1, 10_000),
	// Per client IP (the SOCIAL_CLIENT_IP_HEADER value; IPv6 per /64).
	SOCIAL_RATE_IP_REQUESTS_PER_MINUTE: intFromEnv(600, 1, 100_000),
	SOCIAL_RATE_IP_AUTH_LOOKUPS_PER_MINUTE: intFromEnv(30, 1, 10_000),
});

export interface RateLimitRule {
	readonly limit: number;
	readonly windowMs: number;
}

export interface SocialConfig {
	readonly port: number;
	readonly host: string;
	readonly databaseUrl: string;
	readonly fluxerApiUrl: string;
	readonly allowedOrigins: ReadonlyArray<string>;
	readonly snowflakeWorkerId: number;
	/** When set, only these users may use Social (closed beta). `null` means everyone. */
	readonly betaUserIds: ReadonlySet<string> | null;
	/** Social owners (SOCIAL_ADMIN_USER_IDS): admins in addition to Fluxer staff, see the env comment. */
	readonly adminUserIds: ReadonlySet<string>;
	/** Lower-case name of the header that carries the user's IP from the edge (see SOCIAL_CLIENT_IP_HEADER). */
	readonly clientIpHeader: string;
	readonly limits: {
		readonly postMaxLength: number;
		readonly commentMaxLength: number;
		readonly maxMediaPerPost: number;
		readonly maxRevisionsPerPost: number;
		readonly pollOptionMaxLength: number;
		readonly pollMinDurationSeconds: number;
		readonly pollMaxDurationSeconds: number;
		readonly maxImageBytes: number;
		readonly maxImageDimension: number;
		readonly maxImageInputPixels: number;
		readonly imageQueueMaxWaiting: number;
	};
	readonly media: {
		readonly signingSecret: string;
		readonly urlTtlSeconds: number;
		readonly orphanTtlSeconds: number;
		readonly cleanupIntervalSeconds: number;
		/** How long images of deleted posts are kept (hidden) before the files are removed. */
		readonly deletedRetentionDays: number;
	};
	readonly s3: {
		readonly endpoint: string;
		readonly region: string;
		readonly bucket: string;
		readonly accessKeyId: string;
		readonly secretAccessKey: string;
		readonly forcePathStyle: boolean;
		readonly createBucket: boolean;
	};
	readonly cache: {
		readonly authTtlMs: number;
		readonly relationshipTtlMs: number;
		readonly negativeAuthTtlMs: number;
		/** Maximum age of the staff flag on /v1/mod requests. */
		readonly adminRecheckMs: number;
	};
	readonly fluxerTimeoutMs: number;
	readonly rateLimits: {
		readonly post: RateLimitRule;
		readonly comment: RateLimitRule;
		readonly like: RateLimitRule;
		readonly upload: RateLimitRule;
		readonly edit: RateLimitRule;
		readonly vote: RateLimitRule;
		readonly report: RateLimitRule;
		readonly moderation: RateLimitRule;
		/** Every /v1 request, keyed by client IP. */
		readonly ip_request: RateLimitRule;
		/** Token lookups at the Soverix API (cache misses), keyed by client IP. */
		readonly auth_lookup: RateLimitRule;
	};
}

export class ConfigError extends Error {}

export function loadConfig(env: Record<string, string | undefined> = process.env): SocialConfig {
	const parsed = ConfigSchema.safeParse(env);
	if (!parsed.success) {
		const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
		throw new ConfigError(`Invalid Soverix Social configuration: ${details}`);
	}
	const c = parsed.data;
	return {
		port: c.SOCIAL_PORT,
		host: c.SOCIAL_HOST,
		databaseUrl: c.SOCIAL_DATABASE_URL,
		fluxerApiUrl: c.SOCIAL_FLUXER_API_URL.replace(/\/+$/u, ''),
		allowedOrigins: c.SOCIAL_ALLOWED_ORIGINS,
		snowflakeWorkerId: c.SOCIAL_SNOWFLAKE_WORKER_ID,
		betaUserIds: c.SOCIAL_BETA_USER_IDS,
		adminUserIds: c.SOCIAL_ADMIN_USER_IDS ?? new Set(),
		clientIpHeader: c.SOCIAL_CLIENT_IP_HEADER,
		limits: {
			postMaxLength: c.SOCIAL_POST_MAX_LENGTH,
			commentMaxLength: c.SOCIAL_COMMENT_MAX_LENGTH,
			maxMediaPerPost: c.SOCIAL_MAX_MEDIA_PER_POST,
			maxRevisionsPerPost: c.SOCIAL_MAX_REVISIONS_PER_POST,
			pollOptionMaxLength: c.SOCIAL_POLL_OPTION_MAX_LENGTH,
			pollMinDurationSeconds: c.SOCIAL_POLL_MIN_DURATION_SECONDS,
			pollMaxDurationSeconds: c.SOCIAL_POLL_MAX_DURATION_DAYS * 86_400,
			maxImageBytes: c.SOCIAL_MAX_IMAGE_BYTES,
			maxImageDimension: c.SOCIAL_MAX_IMAGE_DIMENSION,
			maxImageInputPixels: c.SOCIAL_MAX_IMAGE_INPUT_PIXELS,
			imageQueueMaxWaiting: c.SOCIAL_IMAGE_QUEUE_MAX_WAITING,
		},
		media: {
			signingSecret: c.SOCIAL_MEDIA_SIGNING_SECRET,
			urlTtlSeconds: c.SOCIAL_MEDIA_URL_TTL_SECONDS,
			orphanTtlSeconds: c.SOCIAL_MEDIA_ORPHAN_TTL_SECONDS,
			cleanupIntervalSeconds: c.SOCIAL_MEDIA_CLEANUP_INTERVAL_SECONDS,
			deletedRetentionDays: c.SOCIAL_DELETED_MEDIA_RETENTION_DAYS,
		},
		s3: {
			endpoint: c.SOCIAL_S3_ENDPOINT,
			region: c.SOCIAL_S3_REGION,
			bucket: c.SOCIAL_S3_BUCKET,
			accessKeyId: c.SOCIAL_S3_ACCESS_KEY_ID,
			secretAccessKey: c.SOCIAL_S3_SECRET_ACCESS_KEY,
			forcePathStyle: c.SOCIAL_S3_FORCE_PATH_STYLE,
			createBucket: c.SOCIAL_S3_CREATE_BUCKET,
		},
		cache: {
			authTtlMs: c.SOCIAL_AUTH_CACHE_TTL_SECONDS * 1000,
			relationshipTtlMs: c.SOCIAL_RELATIONSHIP_CACHE_TTL_SECONDS * 1000,
			negativeAuthTtlMs: c.SOCIAL_NEGATIVE_AUTH_CACHE_TTL_SECONDS * 1000,
			adminRecheckMs: c.SOCIAL_ADMIN_RECHECK_SECONDS * 1000,
		},
		fluxerTimeoutMs: c.SOCIAL_FLUXER_TIMEOUT_MS,
		rateLimits: {
			post: {limit: c.SOCIAL_RATE_POSTS_PER_HOUR, windowMs: 60 * 60 * 1000},
			comment: {limit: c.SOCIAL_RATE_COMMENTS_PER_10_MINUTES, windowMs: 10 * 60 * 1000},
			like: {limit: c.SOCIAL_RATE_LIKES_PER_MINUTE, windowMs: 60 * 1000},
			upload: {limit: c.SOCIAL_RATE_UPLOADS_PER_HOUR, windowMs: 60 * 60 * 1000},
			edit: {limit: c.SOCIAL_RATE_EDITS_PER_HOUR, windowMs: 60 * 60 * 1000},
			vote: {limit: c.SOCIAL_RATE_VOTES_PER_HOUR, windowMs: 60 * 60 * 1000},
			report: {limit: c.SOCIAL_RATE_REPORTS_PER_HOUR, windowMs: 60 * 60 * 1000},
			moderation: {limit: c.SOCIAL_RATE_MODERATION_PER_HOUR, windowMs: 60 * 60 * 1000},
			ip_request: {limit: c.SOCIAL_RATE_IP_REQUESTS_PER_MINUTE, windowMs: 60 * 1000},
			auth_lookup: {limit: c.SOCIAL_RATE_IP_AUTH_LOOKUPS_PER_MINUTE, windowMs: 60 * 1000},
		},
	};
}
