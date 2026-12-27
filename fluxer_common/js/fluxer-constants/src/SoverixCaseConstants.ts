// SPDX-License-Identifier: AGPL-3.0-or-later

/** Soverix case log: what moderation did to the members of one community. Shared by the API and the web client. */

export const SOVERIX_CASE_KINDS = [
	'warning',
	'timeout',
	/** A moderator ended a timeout early. */
	'timeout_end',
	'kick',
	'ban',
	'unban',
	'note',
	/** The active warnings of the member were cleared. */
	'reset',
] as const;
export type SoverixCaseKind = (typeof SOVERIX_CASE_KINDS)[number];

/** The others only tell what happened, there is nothing to take back. */
export const SOVERIX_CASE_VOIDABLE_KINDS: ReadonlyArray<SoverixCaseKind> = [
	'warning',
	'timeout',
	'kick',
	'ban',
	'note',
];

/** system: Soverix itself, or staff in the admin panel. */
export const SOVERIX_CASE_SOURCES = ['moderator', 'word_filter', 'protection', 'system'] as const;
export type SoverixCaseSource = (typeof SOVERIX_CASE_SOURCES)[number];

/** The rule of a timeout that several warnings brought. */
export const SOVERIX_CASE_ESCALATION_RULE = 'escalation';

/**
 * What became of the message to the member about a warning by hand. pending: the worker has not sent it yet. unknown:
 * the worker was interrupted while it was sending, and it never sends twice. off: the moderator did not want one.
 */
export const SOVERIX_CASE_NOTICES = ['pending', 'sent', 'failed', 'unknown', 'off'] as const;
export type SoverixCaseNotice = (typeof SOVERIX_CASE_NOTICES)[number];

/** In days. Notes are kept as long as everything else. */
export const SOVERIX_CASE_RETENTION_DAYS = [90, 180, 365] as const;
export type SoverixCaseRetentionDays = (typeof SOVERIX_CASE_RETENTION_DAYS)[number];
export const SOVERIX_CASE_DEFAULT_RETENTION_DAYS: SoverixCaseRetentionDays = 365;

/**
 * Who may do what, by role. warn: give a warning. view: cases, active warnings and notes. manage: reset warnings and
 * void cases, it includes the other two. One that was never set or was emptied on
 * purpose falls back to the permission to time out members. One whose roles were all deleted stays closed.
 */
export const SOVERIX_CASE_ACCESS_KEYS = ['warn', 'view', 'manage'] as const;
export type SoverixCaseAccessKey = (typeof SOVERIX_CASE_ACCESS_KEYS)[number];
export const SOVERIX_CASE_MAX_ACCESS_ROLES = 25;

export const SOVERIX_CASE_TEXT_MAX_LENGTH = 500;
export const SOVERIX_CASE_PAGE_SIZE = 20;
/** The ready reasons of a community. A case keeps the final text, never a reference to one of these. */
export const SOVERIX_CASE_MAX_REASONS = 25;
export const SOVERIX_CASE_REASON_MAX_LENGTH = 100;
/** The part of a message that a warning quotes. */
export const SOVERIX_CASE_QUOTE_MAX_LENGTH = 200;
export const SOVERIX_CASE_QUOTE_MAX_FILES = 10;

export const SoverixCaseErrorCodes = {
	FEATURE_DISABLED: 'SOVERIX_CASES_DISABLED',
	/** The community has not turned it on. */
	NOT_ENABLED: 'SOVERIX_CASES_NOT_ENABLED',
	UNKNOWN_CASE: 'SOVERIX_CASES_UNKNOWN_CASE',
	/** Nobody handles their own cases, or those of a member above them. */
	TARGET_FORBIDDEN: 'SOVERIX_CASES_TARGET_FORBIDDEN',
	/** Bots and system accounts. */
	TARGET_INVALID: 'SOVERIX_CASES_TARGET_INVALID',
	NOT_VOIDABLE: 'SOVERIX_CASES_NOT_VOIDABLE',
	NOT_EDITABLE: 'SOVERIX_CASES_NOT_EDITABLE',
	ROLE_INVALID: 'SOVERIX_CASES_ROLE_INVALID',
	/** Only roles below the own one can be added or removed. */
	ROLE_FORBIDDEN: 'SOVERIX_CASES_ROLE_FORBIDDEN',
	/** A shorter retention deletes cases, so it needs the access to void them. */
	RETENTION_FORBIDDEN: 'SOVERIX_CASES_RETENTION_FORBIDDEN',
	/** The message is gone, is not from this member, or the moderator cannot read it. */
	MESSAGE_UNAVAILABLE: 'SOVERIX_CASES_MESSAGE_UNAVAILABLE',
	/** A phrase or a link that the instance forbids. */
	TEXT_BLOCKED: 'SOVERIX_CASES_TEXT_BLOCKED',
} as const;

/**
 * Audit log change keys. The first seven are for GUILD_UPDATE, the others for MEMBER_UPDATE. A new note leaves no entry:
 * not everyone who reads the audit log may see the history.
 */
export const SOVERIX_CASE_AUDIT_KEYS = {
	enabled: 'soverix_cases_enabled',
	retention_days: 'soverix_cases_retention_days',
	log_channel_id: 'soverix_cases_log_channel_id',
	reasons: 'soverix_cases_reasons',
	warn: 'soverix_cases_warn_role_ids',
	view: 'soverix_cases_view_role_ids',
	manage: 'soverix_cases_manage_role_ids',
	/** The number of the case. 0: the case could not be stored. */
	warned: 'soverix_case_warned',
	voided: 'soverix_case_voided',
	edited: 'soverix_case_edited',
	/** The reason before and after. Never the text of a note. */
	reason: 'soverix_case_reason',
} as const;
