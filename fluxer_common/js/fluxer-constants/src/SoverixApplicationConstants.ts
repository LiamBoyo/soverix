// SPDX-License-Identifier: AGPL-3.0-or-later

/** Joining a community by application (Soverix applications). Shared by the API and the web client. */

/**
 * In the features of a community while it takes applications. The API sets it, no owner can. It only tells the clients
 * which button to show: who may join is decided by the table of the applications.
 */
export const SOVERIX_APPLICATIONS_FEATURE = 'SOVERIX_APPLICATIONS';

/** In the X-Fluxer-Capabilities of a client that can show the form. Others get the way to a browser in the error. */
export const SOVERIX_APPLICATIONS_CAPABILITY = 'soverix_applications';

export const SOVERIX_QUESTION_TYPES = ['short', 'long', 'single', 'multiple'] as const;
export type SoverixQuestionType = (typeof SOVERIX_QUESTION_TYPES)[number];

export const SOVERIX_APPLICATION_MAX_QUESTIONS = 10;
export const SOVERIX_QUESTION_MAX_LENGTH = 200;
export const SOVERIX_QUESTION_MIN_OPTIONS = 2;
export const SOVERIX_QUESTION_MAX_OPTIONS = 10;
export const SOVERIX_QUESTION_OPTION_MAX_LENGTH = 100;
export const SOVERIX_ANSWER_MAX_LENGTH = {short: 200, long: 1000} as const;
export const SOVERIX_APPLICATION_REASON_MAX_LENGTH = 500;

export const SOVERIX_APPLICATION_MAX_REVIEWER_ROLES = 25;
export const SOVERIX_APPLICATION_MAX_REVIEWER_USERS = 25;

/** Days until somebody who was rejected can apply again. */
export const SOVERIX_APPLICATION_MAX_COOLDOWN_DAYS = 90;
export const SOVERIX_APPLICATION_DEFAULT_COOLDOWN_DAYS = 7;
export const SOVERIX_APPLICATION_WITHDRAWN_COOLDOWN_MS = 60 * 60_000;

export const SOVERIX_APPLICATION_MAX_OPEN_PER_USER = 10;
export const SOVERIX_APPLICATION_MAX_OPEN_PER_GUILD = 500;
export const SOVERIX_APPLICATION_PAGE_SIZE = 25;

/**
 * open: nobody has decided. approved: accepted, but not a member yet. joined: they became a member. expired: nobody
 * decided in time, or the applicant did not join in time. closed: the community stopped taking applications.
 */
export const SOVERIX_APPLICATION_STATUSES = [
	'open',
	'approved',
	'joined',
	'rejected',
	'withdrawn',
	'expired',
	'closed',
] as const;
export type SoverixApplicationStatus = (typeof SOVERIX_APPLICATION_STATUSES)[number];

/** The lists of the reviewers. The other statuses are none of their business: there is nothing left to read. */
export const SOVERIX_APPLICATION_LISTS = {
	open: ['open'],
	accepted: ['approved', 'joined'],
	rejected: ['rejected'],
} as const satisfies Record<string, ReadonlyArray<SoverixApplicationStatus>>;
export type SoverixApplicationList = keyof typeof SOVERIX_APPLICATION_LISTS;

/** How many days a status lasts. After that an open or approved one expires, and every other one is deleted. */
export const SOVERIX_APPLICATION_DAYS: Readonly<Record<SoverixApplicationStatus, number>> = {
	open: 60,
	approved: 30,
	joined: 90,
	rejected: 30,
	withdrawn: 30,
	expired: 30,
	closed: 30,
};

/** What becomes of the open applications when a community stops taking them. */
export const SOVERIX_APPLICATION_LEFTOVERS = ['accept', 'close', 'keep'] as const;
export type SoverixApplicationLeftovers = (typeof SOVERIX_APPLICATION_LEFTOVERS)[number];

export const SOVERIX_APPLICATION_ACTIONS = ['accept', 'reject', 'ban'] as const;
export type SoverixApplicationAction = (typeof SOVERIX_APPLICATION_ACTIONS)[number];

/** Sent to the sessions of the applicant when something about their application changed. */
export const SOVERIX_APPLICATION_STATE_EVENT = 'SOVERIX_APPLICATION_STATE';

/** Audit log change keys (action GUILD_UPDATE, for a decision MEMBER_UPDATE). Never an answer or a reason. */
export const SOVERIX_APPLICATION_AUDIT_KEYS = {
	enabled: 'soverix_applications_enabled',
	leftovers: 'soverix_applications_leftovers',
	/** Only that they changed. */
	questions: 'soverix_applications_questions',
	reviewers: 'soverix_applications_reviewers',
	cooldown: 'soverix_applications_cooldown_days',
	channel: 'soverix_applications_channel_id',
	decision: 'soverix_application_decision',
} as const;

export const SoverixApplicationErrorCodes = {
	/** Turned off on the instance. Communities that need an application stay closed. */
	FEATURE_DISABLED: 'SOVERIX_APPLICATIONS_DISABLED',
	/** The join needs an application first. */
	REQUIRED: 'SOVERIX_APPLICATION_REQUIRED',
	/** The community takes applications, but not now: the instance, a raid, or too many open ones. */
	PAUSED: 'SOVERIX_APPLICATIONS_PAUSED',
	/** No form for this user: it takes an invite, a listing or an earlier application. */
	FORM_UNAVAILABLE: 'SOVERIX_APPLICATION_FORM_UNAVAILABLE',
	FORM_CHANGED: 'SOVERIX_APPLICATION_FORM_CHANGED',
	RULES_NOT_ACCEPTED: 'SOVERIX_APPLICATION_RULES_NOT_ACCEPTED',
	ANSWER_INVALID: 'SOVERIX_APPLICATION_ANSWER_INVALID',
	ALREADY_OPEN: 'SOVERIX_APPLICATION_ALREADY_OPEN',
	TOO_MANY_OPEN: 'SOVERIX_APPLICATION_TOO_MANY_OPEN',
	/** `retry_at` tells when they can apply again. */
	TOO_EARLY: 'SOVERIX_APPLICATION_TOO_EARLY',
	UNKNOWN: 'SOVERIX_APPLICATION_UNKNOWN',
	/** Somebody else was faster. The error has the decision. */
	ALREADY_DECIDED: 'SOVERIX_APPLICATION_ALREADY_DECIDED',
	APPLICANT_BANNED: 'SOVERIX_APPLICATION_APPLICANT_BANNED',
	APPLICANT_GONE: 'SOVERIX_APPLICATION_APPLICANT_GONE',
	QUESTIONS_EMPTY: 'SOVERIX_APPLICATION_QUESTIONS_EMPTY',
	/** Turning it off needs a choice about the open applications. The error has their number. */
	OPEN_LEFT: 'SOVERIX_APPLICATION_OPEN_LEFT',
	/** The community that every account of the instance joins cannot ask for one. */
	SINGLE_COMMUNITY: 'SOVERIX_APPLICATION_SINGLE_COMMUNITY',
	REVIEWER_INVALID: 'SOVERIX_APPLICATION_REVIEWER_INVALID',
	CHANNEL_UNAVAILABLE: 'SOVERIX_APPLICATION_CHANNEL_UNAVAILABLE',
} as const;
