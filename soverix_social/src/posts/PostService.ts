// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Viewer} from '../auth/AuthService.ts';
import type {SocialConfig} from '../Config.ts';
import type {Database, Queryable} from '../db/Database.ts';
import {Errors} from '../Errors.ts';
import type {MediaSigner} from '../media/MediaSigner.ts';
import type {RateLimiter} from '../RateLimiter.ts';
import type {SnowflakeGenerator} from '../Snowflake.ts';
import {type CommentPolicy, canView, isBlockedEitherWay} from '../visibility/CanView.ts';
import {hydratePosts} from './PostHydrator.ts';
import {POST_COLUMNS, type PostJson, type PostPage, type PostRow, visibilityFacts} from './PostTypes.ts';

export interface CreatePostInput {
	readonly body: string;
	readonly mediaIds: ReadonlyArray<string>;
	readonly commentPolicy: CommentPolicy;
}

export interface PageInput {
	readonly before: string | null;
	readonly limit: number;
}

/** Counts Unicode code points, so an emoji or accented letter counts as one character. */
export function textLength(text: string): number {
	let length = 0;
	for (const _ of text) {
		length += 1;
	}
	return length;
}

export class PostService {
	public constructor(
		private readonly db: Database,
		private readonly ids: SnowflakeGenerator,
		private readonly signer: MediaSigner,
		private readonly rateLimiter: RateLimiter,
		private readonly limits: SocialConfig['limits'],
	) {}

	public async create(viewer: Viewer, input: CreatePostInput): Promise<PostJson> {
		const body = input.body.trim();
		const mediaIds = [...new Set(input.mediaIds)];
		if (textLength(body) > this.limits.postMaxLength) {
			throw Errors.validation(`The post may be at most ${this.limits.postMaxLength} characters long`, {
				field: 'body',
				max_length: this.limits.postMaxLength,
			});
		}
		if (mediaIds.length > this.limits.maxMediaPerPost) {
			throw Errors.validation(`A post may have at most ${this.limits.maxMediaPerPost} images`, {
				field: 'media_ids',
				max_items: this.limits.maxMediaPerPost,
			});
		}
		if (body.length === 0 && mediaIds.length === 0) {
			throw Errors.validation('A post needs text or at least one image', {field: 'body'});
		}
		this.rateLimiter.consume('post', viewer.userId);

		const postId = this.ids.next();
		const row = await this.db.transaction(async (tx) => {
			const [inserted] = await tx.query<PostRow>(
				`INSERT INTO posts AS p (id, author_user_id, visibility, body, comment_policy)
				 VALUES ($1, $2, 'friends', $3, $4)
				 RETURNING ${POST_COLUMNS}`,
				[postId, viewer.userId, body, input.commentPolicy],
			);
			if (mediaIds.length > 0) {
				const attached = await tx.query<{id: string}>(
					`UPDATE post_media AS m
					 SET post_id = $1, sort = array_position($2::bigint[], m.id) - 1
					 WHERE m.id = ANY($2::bigint[]) AND m.uploader_user_id = $3
					   AND m.post_id IS NULL AND m.deleted_at IS NULL
					 RETURNING m.id::text AS id`,
					[postId, mediaIds, viewer.userId],
				);
				if (attached.length !== mediaIds.length) {
					// Rolls back the post as well.
					throw Errors.validation('Some media ids are unknown, already used or not yours', {field: 'media_ids'});
				}
			}
			return inserted;
		});
		const [json] = await hydratePosts(this.db, this.signer, viewer, [row]);
		return json;
	}

	public async get(viewer: Viewer, postId: string): Promise<PostJson> {
		const row = await this.loadViewable(this.db, viewer, postId);
		const [json] = await hydratePosts(this.db, this.signer, viewer, [row]);
		return json;
	}

	public async delete(viewer: Viewer, postId: string): Promise<void> {
		await this.db.transaction(async (tx) => {
			const row = await this.loadRow(tx, postId, true);
			if (row === null || row.deleted_at !== null) {
				throw Errors.postUnavailable();
			}
			if (row.author_user_id !== viewer.userId) {
				throw canView(viewer, visibilityFacts(row))
					? Errors.forbidden('NOT_POST_AUTHOR', 'Only the author can delete this post')
					: Errors.postUnavailable();
			}
			await tx.query('UPDATE posts SET deleted_at = now(), deleted_by = $2 WHERE id = $1', [postId, viewer.userId]);
			// The media cleanup job removes the stored objects.
			await tx.query('UPDATE post_media SET deleted_at = now() WHERE post_id = $1 AND deleted_at IS NULL', [postId]);
		});
	}

	/** Friends feed: the viewer's own posts and their friends' posts, newest first. */
	public async feed(viewer: Viewer, page: PageInput): Promise<PostPage> {
		return await this.page(viewer, [viewer.userId, ...viewer.friendIds], page);
	}

	/** A single user's wall, filtered by the same visibility rule. */
	public async wall(viewer: Viewer, userId: string, page: PageInput): Promise<PostPage> {
		return await this.page(viewer, [userId], page);
	}

	public async like(viewer: Viewer, postId: string): Promise<{liked: true; like_count: number}> {
		this.rateLimiter.consume('like', viewer.userId);
		return await this.db.transaction(async (tx) => {
			await this.loadViewable(tx, viewer, postId, true);
			const inserted = await tx.query(
				`INSERT INTO post_likes (post_id, user_id) VALUES ($1, $2)
				 ON CONFLICT (post_id, user_id) DO NOTHING RETURNING post_id`,
				[postId, viewer.userId],
			);
			if (inserted.length > 0) {
				await tx.query('UPDATE posts SET like_count = like_count + 1 WHERE id = $1', [postId]);
			}
			return {liked: true, like_count: await this.visibleLikeCount(tx, viewer, postId)};
		});
	}

	public async unlike(viewer: Viewer, postId: string): Promise<{liked: false; like_count: number}> {
		this.rateLimiter.consume('like', viewer.userId);
		return await this.db.transaction(async (tx) => {
			await this.loadViewable(tx, viewer, postId, true);
			const removed = await tx.query('DELETE FROM post_likes WHERE post_id = $1 AND user_id = $2 RETURNING post_id', [
				postId,
				viewer.userId,
			]);
			if (removed.length > 0) {
				await tx.query('UPDATE posts SET like_count = like_count - 1 WHERE id = $1', [postId]);
			}
			return {liked: false, like_count: await this.visibleLikeCount(tx, viewer, postId)};
		});
	}

	/** Who liked the post, newest first, without users blocked in either direction. */
	public async likers(
		viewer: Viewer,
		postId: string,
		page: {limit: number; offset: number},
	): Promise<{users: Array<{user_id: string; liked_at: string}>; next_offset: number | null}> {
		await this.loadViewable(this.db, viewer, postId);
		const rows = await this.db.query<{user_id: string; created_at: Date}>(
			`SELECT user_id::text AS user_id, created_at FROM post_likes
			 WHERE post_id = $1 AND NOT (user_id = ANY($2::bigint[]))
			 ORDER BY created_at DESC, user_id DESC
			 LIMIT $3 OFFSET $4`,
			[postId, [...viewer.blockedEitherWay], page.limit + 1, page.offset],
		);
		const hasMore = rows.length > page.limit;
		return {
			users: rows.slice(0, page.limit).map((row) => ({user_id: row.user_id, liked_at: row.created_at.toISOString()})),
			next_offset: hasMore ? page.offset + page.limit : null,
		};
	}

	/** Loads a post the viewer may see, or throws POST_UNAVAILABLE without revealing why. */
	public async loadViewable(db: Queryable, viewer: Viewer, postId: string, forUpdate = false): Promise<PostRow> {
		const row = await this.loadRow(db, postId, forUpdate);
		if (row === null || !canView(viewer, visibilityFacts(row))) {
			throw Errors.postUnavailable();
		}
		return row;
	}

	private async loadRow(db: Queryable, postId: string, forUpdate: boolean): Promise<PostRow | null> {
		const [row] = await db.query<PostRow>(
			`SELECT ${POST_COLUMNS} FROM posts AS p WHERE p.id = $1 AND p.community_id IS NULL${forUpdate ? ' FOR UPDATE' : ''}`,
			[postId],
		);
		return row ?? null;
	}

	private async page(viewer: Viewer, requestedAuthors: ReadonlyArray<string>, page: PageInput): Promise<PostPage> {
		// SQL narrows to authors the viewer could possibly see; canView stays the authority.
		const authors = requestedAuthors.filter(
			(author) => author === viewer.userId || (viewer.friendIds.has(author) && !isBlockedEitherWay(viewer, author)),
		);
		if (authors.length === 0) {
			return {posts: [], next_before: null};
		}
		const rows = await this.db.query<PostRow>(
			`SELECT ${POST_COLUMNS} FROM posts AS p
			 WHERE p.author_user_id = ANY($1::bigint[]) AND p.deleted_at IS NULL AND p.community_id IS NULL
			   AND ($2::bigint IS NULL OR p.id < $2::bigint)
			 ORDER BY p.id DESC
			 LIMIT $3`,
			[[...new Set(authors)], page.before, page.limit],
		);
		const visible = rows.filter((row) => canView(viewer, visibilityFacts(row)));
		return {
			posts: await hydratePosts(this.db, this.signer, viewer, visible),
			// The cursor follows scanned rows, so a row dropped by canView never stalls paging.
			next_before: rows.length === page.limit ? rows[rows.length - 1].id : null,
		};
	}

	private async visibleLikeCount(db: Queryable, viewer: Viewer, postId: string): Promise<number> {
		const [row] = await db.query<{n: number}>(
			`SELECT (SELECT like_count FROM posts WHERE id = $1) -
			        (SELECT count(*)::int FROM post_likes WHERE post_id = $1 AND user_id = ANY($2::bigint[])) AS n`,
			[postId, [...viewer.blockedEitherWay]],
		);
		return Math.max(0, row?.n ?? 0);
	}
}
