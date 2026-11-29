// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Viewer} from '../auth/AuthService.ts';
import type {Queryable} from '../db/Database.ts';
import type {MediaSigner} from '../media/MediaSigner.ts';
import type {PollService} from '../polls/PollService.ts';
import {canComment} from '../visibility/CanView.ts';
import {type MediaJson, type PostJson, type PostRow, visibilityFacts} from './PostTypes.ts';

interface MediaRow {
	readonly id: string;
	readonly post_id: string;
	readonly type: 'image' | 'gif';
	readonly mime: string;
	readonly width: number;
	readonly height: number;
}

export function mediaJson(signer: MediaSigner, row: Omit<MediaRow, 'post_id'>): MediaJson {
	return {id: row.id, type: row.type, mime: row.mime, width: row.width, height: row.height, url: signer.path(row.id)};
}

/** Turns rows that already passed `canView` into the JSON a specific viewer sees. */
export async function hydratePosts(
	db: Queryable,
	signer: MediaSigner,
	polls: PollService,
	viewer: Viewer,
	rows: ReadonlyArray<PostRow>,
): Promise<Array<PostJson>> {
	if (rows.length === 0) {
		return [];
	}
	const postIds = rows.map((row) => row.id);
	const blocked = [...viewer.blockedEitherWay];

	const pollOwners = rows.flatMap((row) =>
		row.poll_id === null ? [] : [{postId: row.id, pollId: row.poll_id, authorUserId: row.author_user_id}],
	);
	const [media, liked, hiddenLikes, hiddenComments, pollByPost] = await Promise.all([
		db.query<MediaRow>(
			`SELECT id::text AS id, post_id::text AS post_id, type, mime, width, height
			 FROM post_media WHERE post_id = ANY($1::bigint[]) AND deleted_at IS NULL AND detached_at IS NULL
			 ORDER BY post_id, sort`,
			[postIds],
		),
		db.query<{post_id: string}>(
			'SELECT post_id::text AS post_id FROM post_likes WHERE post_id = ANY($1::bigint[]) AND user_id = $2',
			[postIds, viewer.userId],
		),
		blocked.length === 0
			? Promise.resolve([])
			: db.query<{post_id: string; n: number}>(
					`SELECT post_id::text AS post_id, count(*)::int AS n FROM post_likes
					 WHERE post_id = ANY($1::bigint[]) AND user_id = ANY($2::bigint[]) GROUP BY post_id`,
					[postIds, blocked],
				),
		blocked.length === 0
			? Promise.resolve([])
			: db.query<{post_id: string; n: number}>(
					`SELECT post_id::text AS post_id, count(*)::int AS n FROM comments
					 WHERE post_id = ANY($1::bigint[]) AND deleted_at IS NULL AND author_user_id = ANY($2::bigint[])
					 GROUP BY post_id`,
					[postIds, blocked],
				),
		polls.hydrate(db, viewer, pollOwners),
	]);

	const mediaByPost = new Map<string, Array<MediaJson>>();
	for (const row of media) {
		const list = mediaByPost.get(row.post_id) ?? [];
		list.push(mediaJson(signer, row));
		mediaByPost.set(row.post_id, list);
	}
	const likedSet = new Set(liked.map((row) => row.post_id));
	const hiddenLikeCount = new Map(hiddenLikes.map((row) => [row.post_id, row.n]));
	const hiddenCommentCount = new Map(hiddenComments.map((row) => [row.post_id, row.n]));

	return rows.map((row) => ({
		id: row.id,
		author_id: row.author_user_id,
		body: row.body,
		visibility: row.visibility,
		comment_policy: row.comment_policy,
		media: mediaByPost.get(row.id) ?? [],
		poll: pollByPost.get(row.id) ?? null,
		like_count: Math.max(0, row.like_count - (hiddenLikeCount.get(row.id) ?? 0)),
		comment_count: Math.max(0, row.comment_count - (hiddenCommentCount.get(row.id) ?? 0)),
		liked_by_me: likedSet.has(row.id),
		can_comment: canComment(viewer, visibilityFacts(row)),
		can_edit: row.author_user_id === viewer.userId,
		can_delete: row.author_user_id === viewer.userId,
		created_at: row.created_at.toISOString(),
		edited_at: row.edited_at?.toISOString() ?? null,
	}));
}
