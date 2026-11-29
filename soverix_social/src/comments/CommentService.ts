// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Viewer} from '../auth/AuthService.ts';
import type {SocialConfig} from '../Config.ts';
import type {Database, Queryable} from '../db/Database.ts';
import {Errors, SocialError} from '../Errors.ts';
import type {PostService} from '../posts/PostService.ts';
import {textLength} from '../posts/PostService.ts';
import {visibilityFacts} from '../posts/PostTypes.ts';
import type {RateLimiter} from '../RateLimiter.ts';
import type {SnowflakeGenerator} from '../Snowflake.ts';
import {canComment, canView, isBlockedEitherWay} from '../visibility/CanView.ts';

/** How many replies are embedded under each top-level comment; the rest are paged with `parent_id`. */
export const EMBEDDED_REPLY_COUNT = 3;

/**
 * `visible`: normal comment. `deleted`: removed, kept as a placeholder because it has replies.
 * `unavailable`: written by someone blocked in either direction, kept as a placeholder for
 * the same reason. Placeholders carry no author and no body.
 */
export type CommentState = 'visible' | 'deleted' | 'unavailable';

export interface CommentJson {
	readonly id: string;
	readonly post_id: string;
	readonly parent_id: string | null;
	readonly state: CommentState;
	readonly author_id: string | null;
	readonly body: string | null;
	readonly created_at: string;
	readonly can_delete: boolean;
	/** Top-level comments only. */
	readonly reply_count?: number;
	readonly replies?: ReadonlyArray<CommentJson>;
}

interface CommentRow {
	readonly id: string;
	readonly post_id: string;
	readonly parent_comment_id: string | null;
	readonly author_user_id: string;
	readonly body: string;
	readonly deleted_at: Date | null;
	readonly created_at: Date;
}

const COMMENT_COLUMNS = `
	c.id::text AS id,
	c.post_id::text AS post_id,
	c.parent_comment_id::text AS parent_comment_id,
	c.author_user_id::text AS author_user_id,
	c.body,
	c.deleted_at,
	c.created_at`;

export class CommentService {
	public constructor(
		private readonly db: Database,
		private readonly ids: SnowflakeGenerator,
		private readonly posts: PostService,
		private readonly rateLimiter: RateLimiter,
		private readonly limits: SocialConfig['limits'],
	) {}

	public async create(
		viewer: Viewer,
		postId: string,
		input: {body: string; parentId: string | null},
	): Promise<CommentJson> {
		const body = input.body.trim();
		if (body.length === 0) {
			throw Errors.validation('A comment cannot be empty', {field: 'body'});
		}
		if (textLength(body) > this.limits.commentMaxLength) {
			throw Errors.validation(`A comment may be at most ${this.limits.commentMaxLength} characters long`, {
				field: 'body',
				max_length: this.limits.commentMaxLength,
			});
		}
		const commentId = this.ids.next();
		const row = await this.db.transaction(async (tx) => {
			const post = await this.posts.loadViewable(tx, viewer, postId, true);
			if (!canComment(viewer, visibilityFacts(post))) {
				throw Errors.forbidden('COMMENTS_DISABLED', 'The author does not allow comments from you on this post');
			}
			if (input.parentId !== null) {
				const [parent] = await tx.query<CommentRow>(
					`SELECT ${COMMENT_COLUMNS} FROM comments AS c WHERE c.id = $1 AND c.post_id = $2`,
					[input.parentId, postId],
				);
				if (parent === undefined || parent.deleted_at !== null || isBlockedEitherWay(viewer, parent.author_user_id)) {
					throw Errors.validation('The comment you are replying to is not available', {
						field: 'parent_id',
						reason: 'PARENT_UNAVAILABLE',
					});
				}
				if (parent.parent_comment_id !== null) {
					throw Errors.validation('Replies cannot be replied to; reply to the top-level comment', {
						field: 'parent_id',
						reason: 'REPLY_DEPTH_EXCEEDED',
					});
				}
			}
			// Rate limit only once the request is otherwise valid.
			this.rateLimiter.consume('comment', viewer.userId);
			const [inserted] = await tx.query<CommentRow>(
				`INSERT INTO comments AS c (id, post_id, parent_comment_id, author_user_id, body)
				 VALUES ($1, $2, $3, $4, $5)
				 RETURNING ${COMMENT_COLUMNS}`,
				[commentId, postId, input.parentId, viewer.userId, body],
			);
			await tx.query('UPDATE posts SET comment_count = comment_count + 1 WHERE id = $1', [postId]);
			return {row: inserted, postAuthor: post.author_user_id};
		});
		return this.toJson(viewer, row.row, row.postAuthor, 'visible');
	}

	/**
	 * Without `parentId`: top-level comments, oldest first, each with its first replies.
	 * With `parentId`: that comment's replies, oldest first.
	 */
	public async list(
		viewer: Viewer,
		postId: string,
		page: {parentId: string | null; after: string | null; limit: number},
	): Promise<{comments: Array<CommentJson>; next_after: string | null}> {
		const post = await this.posts.loadViewable(this.db, viewer, postId);
		const blocked = [...viewer.blockedEitherWay];

		if (page.parentId !== null) {
			const [parent] = await this.db.query<CommentRow>(
				`SELECT ${COMMENT_COLUMNS} FROM comments AS c WHERE c.id = $1 AND c.post_id = $2`,
				[page.parentId, postId],
			);
			if (parent === undefined || parent.parent_comment_id !== null) {
				throw Errors.commentNotFound();
			}
			const rows = await this.db.query<CommentRow>(
				`SELECT ${COMMENT_COLUMNS} FROM comments AS c
				 WHERE c.parent_comment_id = $1 AND c.deleted_at IS NULL AND NOT (c.author_user_id = ANY($2::bigint[]))
				   AND ($3::bigint IS NULL OR c.id > $3::bigint)
				 ORDER BY c.id ASC LIMIT $4`,
				[page.parentId, blocked, page.after, page.limit],
			);
			return {
				comments: rows.map((row) => this.toJson(viewer, row, post.author_user_id, 'visible')),
				next_after: rows.length === page.limit ? rows[rows.length - 1].id : null,
			};
		}

		const topLevel = await this.db.query<CommentRow>(
			`SELECT ${COMMENT_COLUMNS} FROM comments AS c
			 WHERE c.post_id = $1 AND c.parent_comment_id IS NULL AND ($2::bigint IS NULL OR c.id > $2::bigint)
			 ORDER BY c.id ASC LIMIT $3`,
			[postId, page.after, page.limit],
		);
		const topIds = topLevel.map((row) => row.id);
		const [replyCounts, embeddedReplies] =
			topIds.length === 0
				? [[], []]
				: await Promise.all([
						this.db.query<{parent_id: string; n: number}>(
							`SELECT c.parent_comment_id::text AS parent_id, count(*)::int AS n FROM comments AS c
							 WHERE c.parent_comment_id = ANY($1::bigint[]) AND c.deleted_at IS NULL
							   AND NOT (c.author_user_id = ANY($2::bigint[]))
							 GROUP BY c.parent_comment_id`,
							[topIds, blocked],
						),
						this.db.query<CommentRow>(
							`SELECT * FROM (
								SELECT ${COMMENT_COLUMNS},
								       row_number() OVER (PARTITION BY c.parent_comment_id ORDER BY c.id) AS rn
								FROM comments AS c
								WHERE c.parent_comment_id = ANY($1::bigint[]) AND c.deleted_at IS NULL
								  AND NOT (c.author_user_id = ANY($2::bigint[]))
							 ) AS replies WHERE rn <= $3 ORDER BY id`,
							[topIds, blocked, EMBEDDED_REPLY_COUNT],
						),
					]);
		const countByParent = new Map(replyCounts.map((row) => [row.parent_id, row.n]));
		const repliesByParent = new Map<string, Array<CommentJson>>();
		for (const reply of embeddedReplies) {
			const parentId = reply.parent_comment_id as string;
			const list = repliesByParent.get(parentId) ?? [];
			list.push(this.toJson(viewer, reply, post.author_user_id, 'visible'));
			repliesByParent.set(parentId, list);
		}

		const comments: Array<CommentJson> = [];
		for (const row of topLevel) {
			const replyCount = countByParent.get(row.id) ?? 0;
			const state: CommentState =
				row.deleted_at !== null
					? 'deleted'
					: isBlockedEitherWay(viewer, row.author_user_id)
						? 'unavailable'
						: 'visible';
			if (state !== 'visible' && replyCount === 0) {
				continue;
			}
			comments.push({
				...this.toJson(viewer, row, post.author_user_id, state),
				reply_count: replyCount,
				replies: repliesByParent.get(row.id) ?? [],
			});
		}
		return {comments, next_after: topLevel.length === page.limit ? topLevel[topLevel.length - 1].id : null};
	}

	/**
	 * A Social admin deletes any comment. Returns the row (null if it was already deleted). Runs in
	 * the caller's transaction, which also logs the action.
	 */
	public async moderatorDelete(
		tx: Queryable,
		actorUserId: string,
		commentId: string,
	): Promise<{post_id: string; author_user_id: string} | null> {
		const [comment] = await tx.query<CommentRow>(
			`SELECT ${COMMENT_COLUMNS} FROM comments AS c WHERE c.id = $1 FOR UPDATE`,
			[commentId],
		);
		if (comment === undefined) {
			throw Errors.commentNotFound();
		}
		if (comment.deleted_at !== null) {
			return null;
		}
		await tx.query('UPDATE comments SET deleted_at = now(), deleted_by = $2 WHERE id = $1', [commentId, actorUserId]);
		await tx.query('UPDATE posts SET comment_count = GREATEST(comment_count - 1, 0) WHERE id = $1', [comment.post_id]);
		return {post_id: comment.post_id, author_user_id: comment.author_user_id};
	}

	/** The comment's author or the post's author may delete it. Deleting twice is a no-op. */
	public async delete(viewer: Viewer, commentId: string): Promise<void> {
		await this.db.transaction(async (tx) => {
			const [comment] = await tx.query<CommentRow>(
				`SELECT ${COMMENT_COLUMNS} FROM comments AS c WHERE c.id = $1 FOR UPDATE`,
				[commentId],
			);
			if (comment === undefined) {
				throw Errors.commentNotFound();
			}
			// The comment's author may delete it even if they can no longer see the post.
			const post = await this.posts.loadViewable(tx, viewer, comment.post_id, true).catch((error: unknown) => {
				if (error instanceof SocialError) {
					return null;
				}
				throw error;
			});
			const isCommentAuthor = comment.author_user_id === viewer.userId;
			const isPostAuthor = post !== null && post.author_user_id === viewer.userId;
			if (!isCommentAuthor && !isPostAuthor) {
				throw post !== null && canView(viewer, visibilityFacts(post))
					? Errors.forbidden('NOT_ALLOWED', 'Only the comment author or the post author can delete this comment')
					: Errors.commentNotFound();
			}
			if (comment.deleted_at !== null) {
				return;
			}
			await tx.query('UPDATE comments SET deleted_at = now(), deleted_by = $2 WHERE id = $1', [
				commentId,
				viewer.userId,
			]);
			await tx.query('UPDATE posts SET comment_count = GREATEST(comment_count - 1, 0) WHERE id = $1', [
				comment.post_id,
			]);
		});
	}

	private toJson(viewer: Viewer, row: CommentRow, postAuthorId: string, state: CommentState): CommentJson {
		const visible = state === 'visible';
		return {
			id: row.id,
			post_id: row.post_id,
			parent_id: row.parent_comment_id,
			state,
			author_id: visible ? row.author_user_id : null,
			body: visible ? row.body : null,
			created_at: row.created_at.toISOString(),
			can_delete: visible && (row.author_user_id === viewer.userId || postAuthorId === viewer.userId),
		};
	}
}
