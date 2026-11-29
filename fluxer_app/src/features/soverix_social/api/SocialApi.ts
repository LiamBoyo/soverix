// SPDX-License-Identifier: AGPL-3.0-or-later

import RuntimeConfig from '@app/features/app/state/RuntimeConfig';
import SessionManager from '@app/features/platform/state/AuthSession';
import {pickSocialOrigin, resolveSocialPath, socialApiBase} from '@app/features/soverix_social/api/SocialUrls';

/**
 * Client for the Soverix Social service (soverix_social/), served by the edge at
 * `<instance web origin>/social/v1`.
 *
 * Not built on the shared RestClient on purpose: that client only attaches the session
 * token to same-origin requests, and in the desktop app the page origin is
 * `fluxer-app://app` while Social lives on the instance's https origin. The Social service
 * allows that origin through CORS (no cookies), so the token goes in the Authorization
 * header explicitly.
 */

export type CommentPolicy = 'everyone' | 'friends' | 'nobody';
export type CommentState = 'visible' | 'deleted' | 'unavailable';

export interface SocialMedia {
	readonly id: string;
	readonly type: 'image' | 'gif';
	readonly mime: string;
	readonly width: number;
	readonly height: number;
	readonly url: string;
}

export interface SocialPost {
	readonly id: string;
	readonly author_id: string;
	readonly body: string;
	readonly visibility: 'friends';
	readonly comment_policy: CommentPolicy;
	readonly media: ReadonlyArray<SocialMedia>;
	readonly like_count: number;
	readonly comment_count: number;
	readonly liked_by_me: boolean;
	readonly can_comment: boolean;
	/** Missing on services before the edit release. */
	readonly can_edit?: boolean;
	readonly can_delete: boolean;
	readonly created_at: string;
	readonly edited_at: string | null;
}

export interface SocialPostVersion {
	/** 1 is the original post; the highest number is the current version. */
	readonly version: number;
	readonly current: boolean;
	readonly body: string;
	readonly media: ReadonlyArray<SocialMedia>;
	readonly written_at: string;
	readonly replaced_at: string | null;
}

export interface SocialPostRevisions {
	readonly post_id: string;
	/** Newest first, the current version included. */
	readonly versions: ReadonlyArray<SocialPostVersion>;
}

export interface SocialPostEdit {
	readonly body?: string;
	readonly media_ids?: ReadonlyArray<string>;
	readonly comment_policy?: CommentPolicy;
}

export interface SocialPostPage {
	readonly posts: ReadonlyArray<SocialPost>;
	readonly next_before: string | null;
}

export interface SocialComment {
	readonly id: string;
	readonly post_id: string;
	readonly parent_id: string | null;
	readonly state: CommentState;
	readonly author_id: string | null;
	readonly body: string | null;
	readonly created_at: string;
	readonly can_delete: boolean;
	readonly reply_count?: number;
	readonly replies?: ReadonlyArray<SocialComment>;
}

export interface SocialCommentPage {
	readonly comments: ReadonlyArray<SocialComment>;
	readonly next_after: string | null;
}

export interface SocialConfig {
	/** Whether this user may use Social (false outside the closed beta). Missing on older services. */
	readonly enabled?: boolean;
	/** Whether a beta allow-list (SOCIAL_BETA_USER_IDS) is active. */
	readonly beta?: boolean;
	readonly post_max_length: number;
	readonly comment_max_length: number;
	readonly max_media_per_post: number;
	readonly max_revisions_per_post?: number;
	readonly max_image_bytes: number;
	readonly accepted_image_types: ReadonlyArray<string>;
	readonly comment_policies: ReadonlyArray<CommentPolicy>;
}

export interface SocialLikers {
	readonly users: ReadonlyArray<{user_id: string; liked_at: string}>;
	readonly next_offset: number | null;
}

/** Error from the Social service. `code` is the stable error code (see soverix_social/src/Errors.ts). */
export class SocialApiError extends Error {
	public constructor(
		public readonly status: number,
		public readonly code: string,
		message: string,
		public readonly body: Record<string, unknown> = {},
	) {
		super(message);
	}
}

const REQUEST_TIMEOUT_MS = 30_000;

/** Origin that serves `/social`. Empty string means "same origin as the page" (web client). Never plain http. */
export function socialOrigin(): string {
	const snapshot = RuntimeConfig.getSnapshotOrNull();
	return pickSocialOrigin([snapshot?.webAppEndpoint, snapshot?.apiPublicEndpoint], window.location.href);
}

/** Turns a service-relative path such as `/social/v1/media/1?exp=..` into a loadable URL ('' if not acceptable). */
export function resolveSocialUrl(path: string): string {
	return resolveSocialPath(path, socialOrigin());
}

async function request<T>(
	method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
	path: string,
	options: {json?: unknown; form?: FormData; query?: Record<string, string | number | null | undefined>} = {},
): Promise<T> {
	const base = socialApiBase(socialOrigin(), window.location);
	if (base === null) {
		throw new SocialApiError(0, 'NO_SECURE_ORIGIN', 'Social has no https origin to talk to');
	}
	const url = new URL(`${base}/social/v1${path}`);
	for (const [key, value] of Object.entries(options.query ?? {})) {
		if (value !== null && value !== undefined) url.searchParams.set(key, String(value));
	}
	const headers: Record<string, string> = {Accept: 'application/json'};
	const token = SessionManager.token;
	if (token) headers.Authorization = token;
	let body: BodyInit | undefined;
	if (options.json !== undefined) {
		headers['Content-Type'] = 'application/json';
		body = JSON.stringify(options.json);
	} else if (options.form) {
		body = options.form;
	}

	let response: Response;
	try {
		response = await fetch(url, {
			method,
			headers,
			body,
			credentials: 'omit',
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
	} catch {
		throw new SocialApiError(0, 'NETWORK_ERROR', 'Social is not reachable');
	}
	if (response.status === 204) {
		return undefined as T;
	}
	let parsed: unknown = null;
	try {
		parsed = await response.json();
	} catch {}
	if (!response.ok) {
		const payload = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
		throw new SocialApiError(
			response.status,
			typeof payload.code === 'string' ? payload.code : 'HTTP_ERROR',
			typeof payload.message === 'string' ? payload.message : `HTTP ${response.status}`,
			payload,
		);
	}
	return parsed as T;
}

export const SocialApi = {
	config: () => request<SocialConfig>('GET', '/config'),
	feed: (before: string | null, limit = 20) =>
		request<SocialPostPage>('GET', '/feed', {query: {sort: 'latest', before, limit}}),
	wall: (userId: string, before: string | null, limit = 20) =>
		request<SocialPostPage>('GET', `/users/${userId}/posts`, {query: {before, limit}}),
	getPost: (postId: string) => request<SocialPost>('GET', `/posts/${postId}`),
	createPost: (input: {body: string; media_ids: ReadonlyArray<string>; comment_policy: CommentPolicy}) =>
		request<SocialPost>('POST', '/posts', {json: input}),
	editPost: (postId: string, edit: SocialPostEdit) => request<SocialPost>('PATCH', `/posts/${postId}`, {json: edit}),
	revisions: (postId: string) => request<SocialPostRevisions>('GET', `/posts/${postId}/revisions`),
	deletePost: (postId: string) => request<void>('DELETE', `/posts/${postId}`),
	like: (postId: string) => request<{liked: true; like_count: number}>('PUT', `/posts/${postId}/like`),
	unlike: (postId: string) => request<{liked: false; like_count: number}>('DELETE', `/posts/${postId}/like`),
	likers: (postId: string, offset = 0, limit = 50) =>
		request<SocialLikers>('GET', `/posts/${postId}/likes`, {query: {offset, limit}}),
	comments: (postId: string, page: {parentId?: string | null; after?: string | null; limit?: number} = {}) =>
		request<SocialCommentPage>('GET', `/posts/${postId}/comments`, {
			query: {parent_id: page.parentId, after: page.after, limit: page.limit},
		}),
	createComment: (postId: string, body: string, parentId: string | null) =>
		request<SocialComment>('POST', `/posts/${postId}/comments`, {json: {body, parent_id: parentId}}),
	deleteComment: (commentId: string) => request<void>('DELETE', `/comments/${commentId}`),
	uploadImage: (file: File) => {
		const form = new FormData();
		form.append('file', file, file.name);
		return request<SocialMedia>('POST', '/media', {form});
	},
};
