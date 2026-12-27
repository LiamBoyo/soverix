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
	/** A phrase or a link that the instance forbids. */
	TEXT_BLOCKED: 'SOVERIX_CASES_TEXT_BLOCKED',
} as const;

/**
 * Audit log change keys. The first five are for GUILD_UPDATE, the others for MEMBER_UPDATE. A new note leaves no entry:
 * not everyone who reads the audit log may see the history.
 */
export const SOVERIX_CASE_AUDIT_KEYS = {
	enabled: 'soverix_cases_enabled',
	retention_days: 'soverix_cases_retention_days',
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
