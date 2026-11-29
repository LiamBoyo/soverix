// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Viewer} from '../auth/AuthService.ts';
import type {SocialConfig} from '../Config.ts';
import type {Database, Queryable, SqlParam} from '../db/Database.ts';
import {Errors} from '../Errors.ts';
import type {MediaSigner} from '../media/MediaSigner.ts';
import type {NormalizedPoll, PollInput, PollService, PollSnapshotItem} from '../polls/PollService.ts';
import type {RateLimiter} from '../RateLimiter.ts';
import type {SnowflakeGenerator} from '../Snowflake.ts';
import {textLength} from '../Text.ts';
import {type CommentPolicy, canView, isBlockedEitherWay, type PostVisibility} from '../visibility/CanView.ts';
import {hydratePosts, mediaJson} from './PostHydrator.ts';
import {
	type MediaSnapshotItem,
	POST_COLUMNS,
	type PostJson,
	type PostPage,
	type PostRevisionsJson,
	type PostRow,
	type PostVersionJson,
	visibilityFacts,
} from './PostTypes.ts';

export interface CreatePostInput {
	readonly body: string;
	readonly mediaIds: ReadonlyArray<string>;
	readonly commentPolicy: CommentPolicy;
	readonly poll?: PollInput | null;
	/** `public` (Everyone) needs the right; the route checks it. */
	readonly visibility?: Extract<PostVisibility, 'friends' | 'public'>;
}

/** Everyone: every post the viewer may see. Friends: the viewer's and their friends' posts. */
export type FeedScope = 'everyone' | 'friends';

/** Fields left out stay as they are. */
export interface EditPostInput {
	readonly body?: string;
	/** The complete new list in display order: kept, re-ordered and newly uploaded images. */
	readonly mediaIds?: ReadonlyArray<string>;
	readonly commentPolicy?: CommentPolicy;
	/** The whole poll (options and settings). Only for a post that has one, and only before the first vote. */
	readonly poll?: PollInput;
	/**
	 * Whether the author may post to Everyone right now. A public post stays editable only with the
	 * right; after it is revoked the post can still be deleted.
	 */
	readonly canPostPublic?: boolean;
}

export interface PageInput {
	readonly before: string | null;
	readonly limit: number;
}

export {textLength};

export class PostService {
	public constructor(
		private readonly db: Database,
		private readonly ids: SnowflakeGenerator,
		private readonly signer: MediaSigner,
		private readonly rateLimiter: RateLimiter,
		private readonly limits: SocialConfig['limits'],
		private readonly polls: PollService,
	) {}

	public async create(viewer: Viewer, input: CreatePostInput): Promise<PostJson> {
		const body = input.body.trim();
		const mediaIds = [...new Set(input.mediaIds)];
		const poll = input.poll ? this.polls.normalize(input.poll) : null;
		this.validateContent(body, mediaIds, poll !== null);
		this.rateLimiter.consume('post', viewer.userId);

		const postId = this.ids.next();
		const row = await this.db.transaction(async (tx) => {
			const pollId = poll === null ? null : await this.polls.insert(tx, poll);
			const [inserted] = await tx.query<PostRow>(
				`INSERT INTO posts AS p (id, author_user_id, visibility, body, comment_policy, poll_id)
				 VALUES ($1, $2, $6, $3, $4, $5)
				 RETURNING ${POST_COLUMNS}`,
				[postId, viewer.userId, body, input.commentPolicy, pollId, input.visibility ?? 'friends'],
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
		const [json] = await hydratePosts(this.db, this.signer, this.polls, viewer, [row]);
		return json;
	}

	/**
	 * Edits the author's own post (SOVERIX-SOCIAL-SPEC.md, "Szerkesztés"). When the text or the images
	 * change, the version being replaced goes to post_revisions and edited_at is set; likes and comments
	 * stay. Images taken out stay attached (detached_at) so the history can still show them. A change
	 * of the comment policy alone is a setting, not a new version.
	 */
	public async edit(viewer: Viewer, postId: string, input: EditPostInput): Promise<PostJson> {
		this.rateLimiter.consume('edit', viewer.userId);
		const row = await this.db.transaction(async (tx) => {
			const current = await this.loadRow(tx, postId, true);
			if (current === null || current.deleted_at !== null) {
				throw Errors.postUnavailable();
			}
			if (current.author_user_id !== viewer.userId) {
				throw canView(viewer, visibilityFacts(current))
					? Errors.forbidden('NOT_POST_AUTHOR', 'Only the author can edit this post')
					: Errors.postUnavailable();
			}
			if (current.visibility === 'public' && input.canPostPublic !== true) {
				throw Errors.publicPostingNotAllowed();
			}
			const currentMedia = await this.currentMedia(tx, postId);
			const body = input.body === undefined ? current.body : input.body.trim();
			const mediaIds = input.mediaIds === undefined ? currentMedia.map((m) => m.id) : [...new Set(input.mediaIds)];
			const pollEdit = await this.preparePollEdit(tx, current, input.poll);
			this.validateContent(body, mediaIds, current.poll_id !== null);

			const contentChanged =
				body !== current.body ||
				mediaIds.length !== currentMedia.length ||
				mediaIds.some((id, index) => id !== currentMedia[index].id) ||
				pollEdit?.optionsChanged === true;
			const commentPolicy = input.commentPolicy ?? current.comment_policy;
			if (!contentChanged && commentPolicy === current.comment_policy && pollEdit?.settingsChanged !== true) {
				return current;
			}
			if (!contentChanged) {
				// Settings only (who may comment, poll settings): not a new version.
				if (pollEdit?.settingsChanged === true && current.poll_id !== null) {
					await this.polls.update(tx, current.poll_id, pollEdit.poll, false);
				}
				const [updated] = await tx.query<PostRow>(
					`UPDATE posts AS p SET comment_policy = $2 WHERE p.id = $1 RETURNING ${POST_COLUMNS}`,
					[postId, commentPolicy],
				);
				return updated;
			}

			const [{n: revisions}] = await tx.query<{n: number}>(
				'SELECT count(*)::int AS n FROM post_revisions WHERE post_id = $1',
				[postId],
			);
			if (revisions >= this.limits.maxRevisionsPerPost) {
				throw Errors.editLimitReached(this.limits.maxRevisionsPerPost);
			}
			const pollSnapshot =
				pollEdit?.before ?? (current.poll_id === null ? null : await this.polls.snapshot(tx, current.poll_id));
			await tx.query(
				`INSERT INTO post_revisions (post_id, revision, body, media_snapshot, poll_snapshot, written_at)
				 VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
				[
					postId,
					revisions + 1,
					current.body,
					JSON.stringify(currentMedia),
					pollSnapshot === null ? null : JSON.stringify(pollSnapshot),
					current.edited_at ?? current.created_at,
				],
			);
			if (pollEdit !== null && current.poll_id !== null) {
				await this.polls.update(tx, current.poll_id, pollEdit.poll, pollEdit.optionsChanged);
			}
			await tx.query(
				`UPDATE post_media SET detached_at = now()
				 WHERE post_id = $1 AND detached_at IS NULL AND deleted_at IS NULL AND NOT (id = ANY($2::bigint[]))`,
				[postId, mediaIds],
			);
			if (mediaIds.length > 0) {
				// New uploads of the author, or images this post had before (re-added from an older version).
				const attached = await tx.query<{id: string}>(
					`UPDATE post_media AS m
					 SET post_id = $1, detached_at = NULL, sort = array_position($2::bigint[], m.id) - 1
					 WHERE m.id = ANY($2::bigint[]) AND m.deleted_at IS NULL
					   AND (m.post_id = $1 OR (m.post_id IS NULL AND m.uploader_user_id = $3))
					 RETURNING m.id::text AS id`,
					[postId, mediaIds, viewer.userId],
				);
				if (attached.length !== mediaIds.length) {
					// Rolls back the revision and the detaching as well.
					throw Errors.validation('Some media ids are unknown, already used or not yours', {field: 'media_ids'});
				}
			}
			const [updated] = await tx.query<PostRow>(
				`UPDATE posts AS p SET body = $2, comment_policy = $3, edited_at = now()
				 WHERE p.id = $1 RETURNING ${POST_COLUMNS}`,
				[postId, body, commentPolicy],
			);
			return updated;
		});
		const [json] = await hydratePosts(this.db, this.signer, this.polls, viewer, [row]);
		return json;
	}

	/** Every version of a post the viewer may see, newest (current) first. */
	public async revisions(viewer: Viewer, postId: string): Promise<PostRevisionsJson> {
		const row = await this.loadViewable(this.db, viewer, postId);
		const [current, currentPoll, revisions] = await Promise.all([
			this.currentMedia(this.db, postId),
			row.poll_id === null ? Promise.resolve(null) : this.polls.snapshot(this.db, row.poll_id),
			this.db.query<{
				revision: number;
				body: string;
				media_snapshot: Array<MediaSnapshotItem>;
				poll_snapshot: Array<PollSnapshotItem> | null;
				written_at: Date;
				edited_at: Date;
			}>(
				`SELECT revision, body, media_snapshot, poll_snapshot, written_at, edited_at FROM post_revisions
				 WHERE post_id = $1 ORDER BY revision DESC`,
				[postId],
			),
		]);
		// Images still stored for this post (detached ones included); anything else is left out.
		const stored = new Set(
			(
				await this.db.query<{id: string}>(
					'SELECT id::text AS id FROM post_media WHERE post_id = $1 AND deleted_at IS NULL',
					[postId],
				)
			).map((media) => media.id),
		);
		const media = (items: ReadonlyArray<MediaSnapshotItem>) =>
			items.filter((item) => stored.has(item.id)).map((item) => mediaJson(this.signer, item));
		const versions: Array<PostVersionJson> = [
			{
				version: revisions.length + 1,
				current: true,
				body: row.body,
				media: media(current),
				poll: pollVersion(currentPoll),
				written_at: (row.edited_at ?? row.created_at).toISOString(),
				replaced_at: null,
			},
			...revisions.map((revision) => ({
				version: revision.revision,
				current: false,
				body: revision.body,
				media: media(revision.media_snapshot),
				poll: pollVersion(revision.poll_snapshot),
				written_at: revision.written_at.toISOString(),
				replaced_at: revision.edited_at.toISOString(),
			})),
		];
		return {post_id: row.id, versions};
	}

	public async get(viewer: Viewer, postId: string): Promise<PostJson> {
		const row = await this.loadViewable(this.db, viewer, postId);
		const [json] = await hydratePosts(this.db, this.signer, this.polls, viewer, [row]);
		return json;
	}

	/**
	 * A Social admin deletes any post (SOVERIX-SOCIAL-SPEC.md, platform moderator). Returns the row,
	 * or null when it was already gone. Runs in the caller's transaction, which also logs the action.
	 */
	public async moderatorDelete(tx: Queryable, actorUserId: string, postId: string): Promise<PostRow | null> {
		const row = await this.loadRow(tx, postId, true);
		if (row === null) {
			throw Errors.postUnavailable();
		}
		if (row.deleted_at !== null) {
			return null;
		}
		await tx.query('UPDATE posts SET deleted_at = now(), deleted_by = $2 WHERE id = $1', [postId, actorUserId]);
		await tx.query('UPDATE post_media SET deleted_at = now() WHERE post_id = $1 AND deleted_at IS NULL', [postId]);
		return row;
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

	/** Newest first. Friends: own and friends' posts; Everyone: those plus every public post. */
	public async feed(viewer: Viewer, page: PageInput, scope: FeedScope = 'friends'): Promise<PostPage> {
		if (scope === 'friends') {
			return await this.page(viewer, [viewer.userId, ...viewer.friendIds], page);
		}
		const authors = this.visibleAuthors(viewer, [viewer.userId, ...viewer.friendIds]);
		return await this.scan(
			viewer,
			`(p.visibility = 'public' OR p.author_user_id = ANY($3::bigint[])) AND NOT (p.author_user_id = ANY($4::bigint[]))`,
			[authors, [...viewer.blockedEitherWay]],
			page,
		);
	}

	/** A single user's wall, filtered by the same visibility rule: all of a friend's posts, a stranger's public ones. */
	public async wall(viewer: Viewer, userId: string, page: PageInput): Promise<PostPage> {
		if (userId === viewer.userId || viewer.friendIds.has(userId) || isBlockedEitherWay(viewer, userId)) {
			return await this.page(viewer, [userId], page);
		}
		return await this.scan(viewer, `p.author_user_id = $3::bigint AND p.visibility = 'public'`, [userId], page);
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

	/** Replaces the viewer's vote (SOVERIX-SOCIAL-SPEC.md, "Szavazás"); answers with the updated post. */
	public async vote(viewer: Viewer, pollId: string, optionIds: ReadonlyArray<string>): Promise<PostJson> {
		this.rateLimiter.consume('vote', viewer.userId);
		const row = await this.db.transaction(async (tx) => {
			const post = await this.loadViewableByPoll(tx, viewer, pollId);
			await this.polls.vote(tx, viewer, pollId, optionIds);
			return post;
		});
		return await this.get(viewer, row.id);
	}

	public async unvote(viewer: Viewer, pollId: string): Promise<PostJson> {
		this.rateLimiter.consume('vote', viewer.userId);
		const row = await this.db.transaction(async (tx) => {
			const post = await this.loadViewableByPoll(tx, viewer, pollId);
			await this.polls.unvote(tx, viewer, pollId);
			return post;
		});
		return await this.get(viewer, row.id);
	}

	/** The author closes the poll now; from then on nobody can vote and everyone sees the results. */
	public async closePoll(viewer: Viewer, pollId: string): Promise<PostJson> {
		this.rateLimiter.consume('edit', viewer.userId);
		const row = await this.db.transaction(async (tx) => {
			const post = await this.loadViewableByPoll(tx, viewer, pollId);
			if (post.author_user_id !== viewer.userId) {
				throw Errors.forbidden('NOT_POST_AUTHOR', 'Only the author can close this poll');
			}
			await this.polls.close(tx, pollId);
			return post;
		});
		return await this.get(viewer, row.id);
	}

	public async pollVoters(
		viewer: Viewer,
		pollId: string,
		optionId: string,
		page: {limit: number; offset: number},
	): Promise<{users: Array<{user_id: string; voted_at: string}>; next_offset: number | null}> {
		const post = await this.loadViewableByPoll(this.db, viewer, pollId);
		return await this.polls.voters(
			this.db,
			viewer,
			{postId: post.id, pollId, authorUserId: post.author_user_id},
			optionId,
			page,
		);
	}

	/** Loads a post the viewer may see, or throws POST_UNAVAILABLE without revealing why. */
	public async loadViewable(db: Queryable, viewer: Viewer, postId: string, forUpdate = false): Promise<PostRow> {
		const row = await this.loadRow(db, postId, forUpdate);
		if (row === null || !canView(viewer, visibilityFacts(row))) {
			throw Errors.postUnavailable();
		}
		return row;
	}

	private validateContent(body: string, mediaIds: ReadonlyArray<string>, hasPoll: boolean): void {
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
		if (body.length === 0 && mediaIds.length === 0 && !hasPoll) {
			throw Errors.validation('A post needs text, an image or a poll', {field: 'body'});
		}
	}

	/** Checks a poll edit against the current poll; null when the edit does not touch the poll. */
	private async preparePollEdit(
		tx: Queryable,
		current: PostRow,
		input: PollInput | undefined,
	): Promise<{
		poll: NormalizedPoll;
		before: Array<PollSnapshotItem>;
		optionsChanged: boolean;
		settingsChanged: boolean;
	} | null> {
		if (input === undefined) {
			return null;
		}
		if (current.poll_id === null) {
			// A poll is only added when the post is created (owner decision, 2026-11-29).
			throw Errors.validation('This post has no poll', {field: 'poll'});
		}
		const row = await this.polls.lock(tx, current.poll_id);
		if (this.polls.isClosed(row)) {
			throw Errors.pollClosed();
		}
		if (await this.polls.hasVotes(tx, current.poll_id)) {
			throw Errors.pollHasVotes();
		}
		const poll = this.polls.normalize(input);
		const before = await this.polls.snapshot(tx, current.poll_id);
		const optionsChanged =
			before.length !== poll.labels.length || before.some((option, index) => option.label !== poll.labels[index]);
		const settingsChanged =
			row.multiple_choice !== poll.multipleChoice ||
			row.show_voters !== poll.showVoters ||
			(row.ends_at?.getTime() ?? null) !== (poll.endsAt?.getTime() ?? null);
		return {poll, before, optionsChanged, settingsChanged};
	}

	private async loadViewableByPoll(db: Queryable, viewer: Viewer, pollId: string): Promise<PostRow> {
		const [row] = await db.query<PostRow>(
			`SELECT ${POST_COLUMNS} FROM posts AS p WHERE p.poll_id = $1 AND p.community_id IS NULL`,
			[pollId],
		);
		if (row === undefined || !canView(viewer, visibilityFacts(row))) {
			throw Errors.postUnavailable();
		}
		return row;
	}

	/** The images of the current version, in display order. */
	private async currentMedia(db: Queryable, postId: string): Promise<Array<MediaSnapshotItem>> {
		return await db.query<MediaSnapshotItem>(
			`SELECT id::text AS id, type, mime, width, height FROM post_media
			 WHERE post_id = $1 AND deleted_at IS NULL AND detached_at IS NULL ORDER BY sort, id`,
			[postId],
		);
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
		const authors = this.visibleAuthors(viewer, requestedAuthors);
		if (authors.length === 0) {
			return {posts: [], next_before: null};
		}
		return await this.scan(viewer, 'p.author_user_id = ANY($3::bigint[])', [authors], page);
	}

	private visibleAuthors(viewer: Viewer, requested: Iterable<string>): Array<string> {
		return [
			...new Set(
				[...requested].filter(
					(author) => author === viewer.userId || (viewer.friendIds.has(author) && !isBlockedEitherWay(viewer, author)),
				),
			),
		];
	}

	/** One page of live posts matching `where` (its parameters start at $3; $1 is `before`, $2 the limit), filtered by canView. */
	private async scan(
		viewer: Viewer,
		where: string,
		params: ReadonlyArray<SqlParam>,
		page: PageInput,
	): Promise<PostPage> {
		const rows = await this.db.query<PostRow>(
			`SELECT ${POST_COLUMNS} FROM posts AS p
			 WHERE ${where} AND p.deleted_at IS NULL AND p.community_id IS NULL
			   AND ($1::bigint IS NULL OR p.id < $1::bigint)
			 ORDER BY p.id DESC
			 LIMIT $2`,
			[page.before, page.limit, ...params],
		);
		const visible = rows.filter((row) => canView(viewer, visibilityFacts(row)));
		return {
			posts: await hydratePosts(this.db, this.signer, this.polls, viewer, visible),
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

function pollVersion(snapshot: ReadonlyArray<PollSnapshotItem> | null): PostVersionJson['poll'] {
	return snapshot === null ? null : {options: snapshot.map((option) => ({id: option.id, label: option.label}))};
}
