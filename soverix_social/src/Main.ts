// SPDX-License-Identifier: AGPL-3.0-or-later

import {serve} from '@hono/node-server';
import {createApp} from './App.ts';
import {AuthService} from './auth/AuthService.ts';
import {loadConfig} from './Config.ts';
import {CommentService} from './comments/CommentService.ts';
import {PgDatabase} from './db/Database.ts';
import {runMigrations} from './db/Migrations.ts';
import {HttpFluxerApi} from './fluxer/FluxerClient.ts';
import {jsonLogger as logger} from './Logger.ts';
import {MediaService} from './media/MediaService.ts';
import {MediaSigner} from './media/MediaSigner.ts';
import {S3MediaStorage} from './media/MediaStorage.ts';
import {ModerationService} from './moderation/ModerationService.ts';
import {PermissionService} from './moderation/PermissionService.ts';
import {SettingsService} from './moderation/SettingsService.ts';
import {PollService} from './polls/PollService.ts';
import {PostService} from './posts/PostService.ts';
import {RateLimiter} from './RateLimiter.ts';
import {SnowflakeGenerator} from './Snowflake.ts';

async function main(): Promise<void> {
	const config = loadConfig();
	const db = new PgDatabase(config.databaseUrl);
	const applied = await runMigrations(db);
	logger.info('migrations done', {applied});

	const storage = new S3MediaStorage(config.s3);
	if (config.s3.createBucket) {
		await storage.ensureBucket();
	}

	const ids = new SnowflakeGenerator(config.snowflakeWorkerId);
	const signer = new MediaSigner(config.media.signingSecret, config.media.urlTtlSeconds);
	const rateLimiter = new RateLimiter(config.rateLimits);
	const auth = new AuthService(
		db,
		new HttpFluxerApi(config.fluxerApiUrl, config.fluxerTimeoutMs, config.clientIpHeader, fetch, logger),
		{
			authTtlMs: config.cache.authTtlMs,
			relationshipTtlMs: config.cache.relationshipTtlMs,
			negativeAuthTtlMs: config.cache.negativeAuthTtlMs,
			betaUserIds: config.betaUserIds,
			adminUserIds: config.adminUserIds,
			rateLimiter,
		},
	);
	const posts = new PostService(db, ids, signer, rateLimiter, config.limits, new PollService(ids, config.limits));
	const comments = new CommentService(db, ids, posts, rateLimiter, config.limits);
	const media = new MediaService(db, ids, storage, signer, rateLimiter, config.limits, config.media, logger);
	const permissions = new PermissionService(db, Date.now, config.adminUserIds);
	const settings = new SettingsService(db, config.limits, config.rateLimits);
	await settings.load();
	const moderation = new ModerationService(db, ids, posts, comments, permissions, settings, signer, rateLimiter);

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
		logger,
	});
	const server = serve({fetch: app.fetch, port: config.port, hostname: config.host}, (info) => {
		logger.info('listening', {port: info.port});
	});

	let cleanupRunning = false;
	const cleanupTimer = setInterval(() => {
		if (cleanupRunning) {
			return;
		}
		cleanupRunning = true;
		media
			.cleanup()
			.then((removed) => {
				if (removed > 0) {
					logger.info('media cleanup', {removed});
				}
			})
			.catch((error: unknown) => logger.error('media cleanup failed', {error: String(error)}))
			.finally(() => {
				cleanupRunning = false;
			});
	}, config.media.cleanupIntervalSeconds * 1000);

	const shutdown = (signal: string) => {
		logger.info('shutting down', {signal});
		clearInterval(cleanupTimer);
		server.close(() => {
			db.close().finally(() => process.exit(0));
		});
		setTimeout(() => process.exit(1), 10_000).unref();
	};
	process.on('SIGTERM', () => shutdown('SIGTERM'));
	process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((error: unknown) => {
	logger.error('startup failed', {error: error instanceof Error ? error.stack : String(error)});
	process.exit(1);
});
