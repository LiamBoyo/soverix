// SPDX-License-Identifier: AGPL-3.0-or-later

export type SocialErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429 | 502 | 503;

/**
 * Error codes are stable API; the client maps them to translated messages.
 * `message` is English and meant for logs and developers.
 */
export class SocialError extends Error {
	public constructor(
		public readonly status: SocialErrorStatus,
		public readonly code: string,
		message: string,
		public readonly extra: Record<string, unknown> = {},
	) {
		super(message);
	}
}

export const Errors = {
	unauthorized: () => new SocialError(401, 'UNAUTHORIZED', 'A valid Soverix session token is required'),
	botsNotAllowed: () => new SocialError(403, 'BOTS_NOT_ALLOWED', 'Bot and system accounts cannot use Social'),
	notInBeta: () => new SocialError(403, 'SOCIAL_NOT_ENABLED', 'Social is not enabled for this account yet'),
	clientIpMissing: () =>
		new SocialError(
			502,
			'CLIENT_IP_MISSING',
			'The request reached Social without the client IP header the Soverix API requires',
		),
	fluxerForbidden: (fluxerCode: string | null) =>
		new SocialError(403, 'FLUXER_FORBIDDEN', 'The Soverix API refused the request', {fluxer_code: fluxerCode}),
	validation: (message: string, extra: Record<string, unknown> = {}) =>
		new SocialError(400, 'VALIDATION_FAILED', message, extra),
	postUnavailable: () => new SocialError(404, 'POST_UNAVAILABLE', 'The post is not available'),
	commentNotFound: () => new SocialError(404, 'COMMENT_NOT_FOUND', 'The comment does not exist'),
	mediaNotFound: () => new SocialError(404, 'MEDIA_NOT_FOUND', 'The media does not exist'),
	forbidden: (code: string, message: string) => new SocialError(403, code, message),
	editLimitReached: (maxRevisions: number) =>
		new SocialError(409, 'EDIT_LIMIT_REACHED', `A post keeps at most ${maxRevisions} earlier versions`, {
			max_revisions: maxRevisions,
		}),
	pollClosed: () => new SocialError(409, 'POLL_CLOSED', 'The poll is closed'),
	pollHasVotes: () =>
		new SocialError(409, 'POLL_HAS_VOTES', 'The poll already has votes; its options can no longer change'),
	pollResultsHidden: () =>
		new SocialError(403, 'POLL_RESULTS_HIDDEN', 'The results show after you vote or when the poll closes'),
	pollVotersHidden: () => new SocialError(403, 'POLL_VOTERS_HIDDEN', 'The author keeps the voters private'),
	postingBanned: (until: string | null, reason: string) =>
		new SocialError(403, 'POSTING_BANNED', 'This account may not post on Social', {until, reason}),
	publicPostingNotAllowed: () =>
		new SocialError(403, 'PUBLIC_POSTING_NOT_ALLOWED', 'Posting to Everyone needs a right from a Social admin'),
	cannotBanOwner: () => new SocialError(403, 'CANNOT_BAN_OWNER', 'Owners cannot be banned from Social'),
	adminBanRequiresOwner: () =>
		new SocialError(403, 'ADMIN_BAN_REQUIRES_OWNER', 'Only an owner can ban or unban an admin'),
	notModerator: () => new SocialError(403, 'NOT_MODERATOR', 'Only Social admins can do this'),
	cannotReportOwn: () => new SocialError(400, 'CANNOT_REPORT_OWN', 'You cannot report your own content'),
	reportNotFound: () => new SocialError(404, 'REPORT_NOT_FOUND', 'The report does not exist'),
	reportHandled: () => new SocialError(409, 'REPORT_ALREADY_HANDLED', 'The report has already been handled'),
	tooLarge: (message: string) => new SocialError(413, 'PAYLOAD_TOO_LARGE', message),
	imageTooManyPixels: (maxPixels: number) =>
		new SocialError(413, 'IMAGE_TOO_MANY_PIXELS', `An image may have at most ${maxPixels} pixels`, {
			max_pixels: maxPixels,
		}),
	unsupportedMedia: (message: string) => new SocialError(415, 'UNSUPPORTED_MEDIA', message),
	rateLimited: (retryAfterSeconds: number) =>
		new SocialError(429, 'RATE_LIMITED', 'Too many requests', {retry_after: retryAfterSeconds}),
	upstream: (message: string) => new SocialError(502, 'UPSTREAM_UNAVAILABLE', message),
	mediaBusy: () =>
		new SocialError(503, 'MEDIA_BUSY', 'Too many images are being processed, try again shortly', {retry_after: 5}),
};
