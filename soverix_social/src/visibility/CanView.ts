// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Viewer} from '../auth/AuthService.ts';

export type PostVisibility = 'friends' | 'selected' | 'public' | 'community' | 'community_friends';
export type CommentPolicy = 'everyone' | 'friends' | 'nobody';

export interface VisibilityFacts {
	readonly authorUserId: string;
	readonly visibility: PostVisibility;
	readonly deletedAt: Date | null;
}

export function isBlockedEitherWay(viewer: Viewer, otherUserId: string): boolean {
	return otherUserId !== viewer.userId && viewer.blockedEitherWay.has(otherUserId);
}

/**
 * The single visibility rule (SOVERIX-SOCIAL-SPEC.md, "Láthatóság"). Feed, user walls,
 * single posts, likes and comments all go through this. `friends` and `public` (Everyone) exist;
 * every other visibility is denied until its phase implements it.
 */
export function canView(viewer: Viewer, post: VisibilityFacts): boolean {
	if (post.deletedAt !== null) {
		return false;
	}
	if (post.authorUserId === viewer.userId) {
		return true;
	}
	if (isBlockedEitherWay(viewer, post.authorUserId)) {
		return false;
	}
	switch (post.visibility) {
		case 'friends':
			return viewer.friendIds.has(post.authorUserId);
		case 'public':
			// Everyone feed: any Social user who is not blocked either way. Posting it needs a right.
			// KNOWN GAP (K1, SECURITY-REVIEW-social-20261129.md): `blockedEitherWay` only knows a block
			// once the blocker has used Social after it. Must be fixed with an internal Soverix endpoint in
			// the Fluxer API before the Everyone feed is opened to everyone (PLAN-social-20261201.3.md).
			return true;
		case 'selected':
		case 'community':
		case 'community_friends':
			return false;
	}
}

/**
 * Assumes `canView` already passed for the post. The author can always comment on their
 * own post; the policy only restricts everyone else.
 */
export function canComment(viewer: Viewer, post: VisibilityFacts & {readonly commentPolicy: CommentPolicy}): boolean {
	if (post.authorUserId === viewer.userId) {
		return true;
	}
	switch (post.commentPolicy) {
		case 'everyone':
			return true;
		case 'friends':
			return viewer.friendIds.has(post.authorUserId);
		case 'nobody':
			return false;
	}
}
