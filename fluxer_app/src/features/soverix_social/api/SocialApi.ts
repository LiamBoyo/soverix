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

export interface SocialPollOption {
	readonly id: string;
	readonly label: string;
	/** Null while the results are hidden from this viewer. */
	readonly vote_count: number | null;
}

export interface SocialPoll {
	readonly id: string;
	readonly multiple_choice: boolean;
	readonly show_voters: boolean;
	readonly ends_at: string | null;
	readonly closed_at: string | null;
	readonly closed: boolean;
	/** The author, those who voted, and everyone once closed. */
	readonly results_visible: boolean;
	readonly voter_count: number | null;
	readonly options: ReadonlyArray<SocialPollOption>;
	readonly my_option_ids: ReadonlyArray<string>;
	readonly can_vote: boolean;
	readonly can_close: boolean;
	readonly can_edit: boolean;
}

export interface SocialPollInput {
	readonly options: ReadonlyArray<string>;
	readonly multiple_choice: boolean;
	readonly show_voters: boolean;
	readonly ends_at: string | null;
}

export type SocialVisibility = 'friends' | 'public';
export type SocialFeedScope = 'everyone' | 'friends';
export type SocialReportReason = 'nsfw' | 'spam' | 'harassment' | 'other';
export type SocialBanDuration = '1d' | '7d' | '30d' | 'permanent';

export interface SocialPostingBan {
	/** Null for a permanent ban. */
	readonly until: string | null;
	readonly reason: string;
	readonly since: string;
}

/** GET /me: the viewer's rights and preferences. */
export interface SocialMe {
	readonly user_id: string;
	readonly is_admin: boolean;
	/** SOCIAL_ADMIN_USER_IDS; missing on services before 20261201.3. */
	readonly is_owner?: boolean;
	readonly can_post_public: boolean;
	readonly posting_ban: SocialPostingBan | null;
	readonly preferences: {readonly default_feed: SocialFeedScope};
	/** Admins only: open reports. */
	readonly open_reports?: number;
}

export type SocialRole = 'owner' | 'admin' | 'user';

export interface SocialUserPermissions {
	readonly user_id: string;
	/** Missing on services before 20261201.3. */
	readonly role?: SocialRole;
	readonly can_post_public: boolean;
	readonly posting_ban: SocialPostingBan | null;
	readonly updated_by: string | null;
	readonly updated_at: string | null;
}

export interface SocialReport {
	readonly id: string;
	readonly target_type: 'post' | 'comment';
	readonly target_id: string;
	readonly post_id: string;
	readonly target_author_id: string;
	readonly reporter_id: string;
	readonly reason: SocialReportReason;
	readonly note: string | null;
	readonly status: 'open' | 'resolved' | 'dismissed';
	readonly handled_by: string | null;
	readonly handled_at: string | null;
	readonly resolution: string | null;
	readonly created_at: string;
	readonly target: {
		readonly body: string | null;
		readonly media: ReadonlyArray<SocialMedia>;
		readonly deleted: boolean;
		readonly created_at: string | null;
	};
	readonly open_reports: number;
}

export interface SocialSetting {
	readonly key: string;
	readonly value: number;
	readonly default: number;
	readonly min: number;
	readonly max: number;
	readonly overridden: boolean;
	readonly updated_by: string | null;
	readonly updated_at: string | null;
}

export interface SocialModAction {
	readonly id: string;
	readonly actor_user_id: string;
	readonly action: string;
	readonly target_type: string;
	readonly target_id: string | null;
	readonly reason: string | null;
	readonly details: Record<string, unknown> | null;
	readonly created_at: string;
}

export interface SocialPost {
	readonly id: string;
	readonly author_id: string;
	readonly body: string;
	readonly visibility: SocialVisibility;
	readonly comment_policy: CommentPolicy;
	readonly media: ReadonlyArray<SocialMedia>;
	/** Missing on services before the poll release. */
	readonly poll?: SocialPoll | null;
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
	readonly poll?: {readonly options: ReadonlyArray<{readonly id: string; readonly label: string}>} | null;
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
	readonly poll?: SocialPollInput;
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
	/** Missing on services before the poll release. */
	readonly poll?: {
		readonly min_options: number;
		readonly max_options: number;
		readonly option_max_length: number;
		readonly min_duration_seconds: number;
		readonly max_duration_seconds: number;
	};
}

export interface SocialPollVoters {
	readonly users: ReadonlyArray<{user_id: string; voted_at: string}>;
	readonly next_offset: number | null;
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
	feed: (scope: SocialFeedScope, before: string | null, limit = 20) =>
		request<SocialPostPage>('GET', '/feed', {query: {sort: 'latest', scope, before, limit}}),
	me: () => request<SocialMe>('GET', '/me'),
	setPreferences: (preferences: {default_feed: SocialFeedScope}) =>
		request<{default_feed: SocialFeedScope}>('PUT', '/settings/preferences', {json: preferences}),
	report: (input: {
		target_type: 'post' | 'comment';
		target_id: string;
		reason: SocialReportReason;
		note: string | null;
	}) => request<{id: string; status: string; created_at: string}>('POST', '/reports', {json: input}),
	mod: {
		reports: (status: SocialReport['status'], before: string | null = null) =>
			request<{reports: ReadonlyArray<SocialReport>; next_before: string | null}>('GET', '/mod/reports', {
				query: {status, before},
			}),
		handleReport: (reportId: string, status: 'resolved' | 'dismissed', resolution: string | null = null) =>
			request<SocialReport>('PATCH', `/mod/reports/${reportId}`, {json: {status, resolution}}),
		deletePost: (postId: string, reason: string | null = null) =>
			request<void>('POST', `/mod/posts/${postId}/delete`, {json: {reason}}),
		deleteComment: (commentId: string, reason: string | null = null) =>
			request<void>('POST', `/mod/comments/${commentId}/delete`, {json: {reason}}),
		users: () => request<{users: ReadonlyArray<SocialUserPermissions>}>('GET', '/mod/users'),
		user: (userId: string) => request<SocialUserPermissions>('GET', `/mod/users/${userId}`),
		updateUser: (
			userId: string,
			change: {
				can_post_public?: boolean;
				ban?: {duration: SocialBanDuration; reason: string} | null;
				demote_public_posts?: boolean;
			},
		) => request<SocialUserPermissions>('PUT', `/mod/users/${userId}`, {json: change}),
		settings: () => request<{settings: ReadonlyArray<SocialSetting>}>('GET', '/mod/settings'),
		updateSettings: (values: Record<string, number | null>) =>
			request<{settings: ReadonlyArray<SocialSetting>}>('PATCH', '/mod/settings', {json: {values}}),
		actions: (before: string | null = null, filter: {actions?: ReadonlyArray<string>; actorId?: string | null} = {}) =>
			request<{actions: ReadonlyArray<SocialModAction>; next_before: string | null}>('GET', '/mod/actions', {
				query: {before, action: filter.actions?.join(',') || null, actor_id: filter.actorId ?? null},
			}),
		actors: () => request<{actors: ReadonlyArray<string>}>('GET', '/mod/actions/actors'),
	},
	wall: (userId: string, before: string | null, limit = 20) =>
		request<SocialPostPage>('GET', `/users/${userId}/posts`, {query: {before, limit}}),
	getPost: (postId: string) => request<SocialPost>('GET', `/posts/${postId}`),
	createPost: (input: {
		visibility: SocialVisibility;
		body: string;
		media_ids: ReadonlyArray<string>;
		comment_policy: CommentPolicy;
		poll: SocialPollInput | null;
	}) => request<SocialPost>('POST', '/posts', {json: input}),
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
	vote: (pollId: string, optionIds: ReadonlyArray<string>) =>
		request<SocialPost>('POST', `/polls/${pollId}/votes`, {json: {option_ids: optionIds}}),
	unvote: (pollId: string) => request<SocialPost>('DELETE', `/polls/${pollId}/votes`),
	closePoll: (pollId: string) => request<SocialPost>('POST', `/polls/${pollId}/close`),
	pollVoters: (pollId: string, optionId: string, offset = 0, limit = 50) =>
		request<SocialPollVoters>('GET', `/polls/${pollId}/votes`, {query: {option_id: optionId, offset, limit}}),
	uploadImage: (file: File) => {
		const form = new FormData();
		form.append('file', file, file.name);
		return request<SocialMedia>('POST', '/media', {form});
	},
};
