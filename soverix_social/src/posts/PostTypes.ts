// SPDX-License-Identifier: AGPL-3.0-or-later

import type {PollJson} from '../polls/PollService.ts';
import type {CommentPolicy, PostVisibility, VisibilityFacts} from '../visibility/CanView.ts';

export const POST_COLUMNS = `
	p.id::text AS id,
	p.author_user_id::text AS author_user_id,
	p.visibility,
	p.body,
	p.comment_policy,
	p.poll_id::text AS poll_id,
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
	readonly poll_id: string | null;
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
	/** Null when the post has no poll. */
	readonly poll: PollJson | null;
	/** Counts exclude likes and comments from users blocked in either direction. */
	readonly like_count: number;
	readonly comment_count: number;
	readonly liked_by_me: boolean;
	readonly can_comment: boolean;
	/** Only the author edits (SOVERIX-SOCIAL-SPEC.md, "Jogosultságok"). */
	readonly can_edit: boolean;
	readonly can_delete: boolean;
	readonly created_at: string;
	/** Time of the latest edit; set means the client shows "edited" and can open the history. */
	readonly edited_at: string | null;
}

/** One entry of `post_revisions.media_snapshot`. */
export interface MediaSnapshotItem {
	readonly id: string;
	readonly type: 'image' | 'gif';
	readonly mime: string;
	readonly width: number;
	readonly height: number;
}

export interface PostVersionJson {
	/** 1 is the original post; the highest number is the current version. */
	readonly version: number;
	readonly current: boolean;
	readonly body: string;
	/** Images the version showed. One that is gone from storage is left out. */
	readonly media: ReadonlyArray<MediaJson>;
	/** The poll options this version showed (labels only); null when it had no poll. */
	readonly poll: {readonly options: ReadonlyArray<{readonly id: string; readonly label: string}>} | null;
	/** When this version was published. */
	readonly written_at: string;
	/** When an edit replaced it; null for the current version. */
	readonly replaced_at: string | null;
}

export interface PostRevisionsJson {
	readonly post_id: string;
	/** Newest first, the current version included. */
	readonly versions: ReadonlyArray<PostVersionJson>;
}

export interface PostPage {
	readonly posts: ReadonlyArray<PostJson>;
	/** Pass as `before` for the next page; null when there are no older posts. */
	readonly next_before: string | null;
}
