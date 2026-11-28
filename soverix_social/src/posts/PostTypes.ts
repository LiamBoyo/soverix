// SPDX-License-Identifier: AGPL-3.0-or-later

import type {CommentPolicy, PostVisibility, VisibilityFacts} from '../visibility/CanView.ts';

export const POST_COLUMNS = `
	p.id::text AS id,
	p.author_user_id::text AS author_user_id,
	p.visibility,
	p.body,
	p.comment_policy,
	p.like_count,
	p.comment_count,
	p.edited_at,
	p.deleted_at,
	p.created_at`;

export interface PostRow {
	readonly id: string;
	readonly author_user_id: string;
	readonly visibility: PostVisibility;
	readonly body: string;
	readonly comment_policy: CommentPolicy;
	readonly like_count: number;
	readonly comment_count: number;
	readonly edited_at: Date | null;
	readonly deleted_at: Date | null;
	readonly created_at: Date;
}

export function visibilityFacts(row: PostRow): VisibilityFacts & {commentPolicy: CommentPolicy} {
	return {
		authorUserId: row.author_user_id,
		visibility: row.visibility,
		deletedAt: row.deleted_at,
		commentPolicy: row.comment_policy,
	};
}

export interface MediaJson {
	readonly id: string;
	readonly type: 'image' | 'gif';
	readonly mime: string;
	readonly width: number;
	readonly height: number;
	/** Path on the instance origin, e.g. `/social/v1/media/<id>?exp=&sig=`. */
	readonly url: string;
}

export interface PostJson {
	readonly id: string;
	readonly author_id: string;
	readonly body: string;
	readonly visibility: PostVisibility;
	readonly comment_policy: CommentPolicy;
	readonly media: ReadonlyArray<MediaJson>;
	/** Counts exclude likes and comments from users blocked in either direction. */
	readonly like_count: number;
	readonly comment_count: number;
	readonly liked_by_me: boolean;
	readonly can_comment: boolean;
	readonly can_delete: boolean;
	readonly created_at: string;
	readonly edited_at: string | null;
}

export interface PostPage {
	readonly posts: ReadonlyArray<PostJson>;
	/** Pass as `before` for the next page; null when there are no older posts. */
	readonly next_before: string | null;
}
