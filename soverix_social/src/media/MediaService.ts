// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Viewer} from '../auth/AuthService.ts';
import type {SocialConfig} from '../Config.ts';
import type {Database} from '../db/Database.ts';
import {Errors} from '../Errors.ts';
import type {Logger} from '../Logger.ts';
import {mediaJson} from '../posts/PostHydrator.ts';
import type {MediaJson} from '../posts/PostTypes.ts';
import type {RateLimiter} from '../RateLimiter.ts';
import type {SnowflakeGenerator} from '../Snowflake.ts';
import {processImage} from './ImageProcessor.ts';
import type {MediaSigner} from './MediaSigner.ts';
import type {MediaStorage} from './MediaStorage.ts';
import {WorkQueue} from './WorkQueue.ts';

export class MediaService {
	/** One image is decoded at a time (see ImageProcessor: sharp.concurrency(1), cache off). */
	private readonly imageQueue: WorkQueue;

	public constructor(
		private readonly db: Database,
		private readonly ids: SnowflakeGenerator,
		private readonly storage: MediaStorage,
		private readonly signer: MediaSigner,
		private readonly rateLimiter: RateLimiter,
		private readonly limits: SocialConfig['limits'],
		private readonly retention: Pick<SocialConfig['media'], 'orphanTtlSeconds' | 'deletedRetentionDays'>,
		private readonly logger: Logger,
	) {
		this.imageQueue = new WorkQueue(1, limits.imageQueueMaxWaiting);
	}

	/** Stores an image that is not attached to a post yet. Unattached uploads expire. */
	public async upload(viewer: Viewer, bytes: Uint8Array): Promise<MediaJson> {
		if (bytes.byteLength > this.limits.maxImageBytes) {
			throw Errors.tooLarge(`An image may be at most ${this.limits.maxImageBytes} bytes`);
		}
		if (bytes.byteLength === 0) {
			throw Errors.validation('The file is empty', {field: 'file'});
		}
		this.rateLimiter.consume('upload', viewer.userId);
		const image = await this.imageQueue.run(() =>
			processImage(bytes, {
				maxDimension: this.limits.maxImageDimension,
				maxInputPixels: this.limits.maxImageInputPixels,
			}),
		);
		const id = this.ids.next();
		const storageKey = `media/${viewer.userId}/${id}.webp`;
		await this.storage.put(storageKey, image.bytes, image.mime);
		try {
			await this.db.query(
				`INSERT INTO post_media (id, uploader_user_id, type, storage_key, mime, width, height, size)
				 VALUES ($1, $2, 'image', $3, $4, $5, $6, $7)`,
				[id, viewer.userId, storageKey, image.mime, image.width, image.height, image.bytes.byteLength],
			);
		} catch (error) {
			await this.storage.delete(storageKey).catch(() => undefined);
			throw error;
		}
		return mediaJson(this.signer, {id, type: 'image', mime: image.mime, width: image.width, height: image.height});
	}

	/** Serves a signed media URL. Signature checks happen in the route; this only resolves the bytes. */
	public async read(mediaId: string): Promise<{bytes: Uint8Array; mime: string}> {
		const [row] = await this.db.query<{storage_key: string; mime: string}>(
			'SELECT storage_key, mime FROM post_media WHERE id = $1 AND deleted_at IS NULL',
			[mediaId],
		);
		if (row === undefined) {
			throw Errors.mediaNotFound();
		}
		const bytes = await this.storage.get(row.storage_key);
		if (bytes === null) {
			throw Errors.mediaNotFound();
		}
		return {bytes, mime: row.mime};
	}

	/**
	 * Two kinds of media get removed:
	 * - uploads never attached to a post within the orphan TTL. They are first marked deleted,
	 *   which also stops a late attach (attaching requires `deleted_at IS NULL`), and go on the same run;
	 * - images of deleted posts, which stay in storage (hidden: every read requires
	 *   `deleted_at IS NULL`) for the retention period, then go.
	 * A row goes only after its object is gone, so a failed S3 call is retried on the next run.
	 */
	public async cleanup(batchSize = 200): Promise<number> {
		await this.db.query(
			`UPDATE post_media SET deleted_at = now()
			 WHERE post_id IS NULL AND deleted_at IS NULL AND created_at < now() - make_interval(secs => $1)`,
			[this.retention.orphanTtlSeconds],
		);
		const rows = await this.db.query<{id: string; storage_key: string}>(
			`SELECT id::text AS id, storage_key FROM post_media
			 WHERE deleted_at IS NOT NULL
			   AND (post_id IS NULL OR deleted_at < now() - make_interval(days => $1))
			 ORDER BY id LIMIT $2`,
			[this.retention.deletedRetentionDays, batchSize],
		);
		let removed = 0;
		for (const row of rows) {
			try {
				await this.storage.delete(row.storage_key);
			} catch (error) {
				this.logger.warn('media cleanup: storage delete failed', {mediaId: row.id, error: String(error)});
				continue;
			}
			await this.db.query('DELETE FROM post_media WHERE id = $1', [row.id]);
			removed += 1;
		}
		return removed;
	}
}
