// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SOVERIX_WORD_FILTER_ACTIONS,
	SOVERIX_WORD_FILTER_MAX_ALLOWED,
	SOVERIX_WORD_FILTER_MAX_ENTRIES,
	SOVERIX_WORD_FILTER_MAX_EXEMPT,
	SOVERIX_WORD_FILTER_MODES,
	SOVERIX_WORD_FILTER_TEST_MAX_LENGTH,
	SOVERIX_WORD_FILTER_TEXT_MAX_LENGTH,
	SOVERIX_WORD_FILTER_TIMEOUT_MAX_MINUTES,
	SOVERIX_WORD_FILTER_WARNING_HOURS_MAX,
	SOVERIX_WORD_FILTER_WARNINGS_MAX,
	SOVERIX_WORD_FILTER_WARNINGS_MIN,
	type SoverixWordFilterAction,
	type SoverixWordFilterForm,
	type SoverixWordFilterMode,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {UserPartialResponse} from '@fluxer/schema/src/domains/user/UserResponseSchemas';
import {SnowflakeType} from '@fluxer/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

const EntryId = z.string().regex(/^[a-z0-9]{1,16}$/u);
const EntryText = z.string().trim().min(1).max(SOVERIX_WORD_FILTER_TEXT_MAX_LENGTH);
/** null: the default action of the community. */
const EntryAction = z.enum(SOVERIX_WORD_FILTER_ACTIONS).nullable();
const EntryMode = z.enum(SOVERIX_WORD_FILTER_MODES);
const TimeoutMinutes = z.number().int().min(1).max(SOVERIX_WORD_FILTER_TIMEOUT_MAX_MINUTES);
/** null: the timeout length of the community. Missing: as it was. */
const EntryTimeout = TimeoutMinutes.nullable().optional();

const Escalation = z.object({
	enabled: z.boolean(),
	warnings: z.number().int().min(SOVERIX_WORD_FILTER_WARNINGS_MIN).max(SOVERIX_WORD_FILTER_WARNINGS_MAX),
	hours: z.number().int().min(1).max(SOVERIX_WORD_FILTER_WARNING_HOURS_MAX),
	timeout_minutes: TimeoutMinutes,
});
export type SoverixWordFilterEscalation = z.infer<typeof Escalation>;

/**
 * Only the differences are sent. The instance checks every request body against its own phrase bans, so a stored
 * word that was banned there later must never be needed to save something else. An optional field keeps its value when
 * it is missing: older clients do not know it.
 */
export const SoverixWordFilterUpdateRequest = z.object({
	enabled: z.boolean(),
	log_channel_id: SnowflakeType.nullable(),
	log_full_words: z.boolean().optional(),
	action: z.enum(SOVERIX_WORD_FILTER_ACTIONS),
	timeout_minutes: TimeoutMinutes.optional(),
	escalation: Escalation.optional(),
	/** The accented letters of Hungarian are letters of their own. */
	accents: z.boolean(),
	check_nicknames: z.boolean().optional(),
	check_thread_names: z.boolean().optional(),
	check_webhooks: z.boolean().optional(),
	exempt_moderators: z.boolean(),
	exempt_role_ids: z.array(SnowflakeType).max(SOVERIX_WORD_FILTER_MAX_EXEMPT),
	exempt_channel_ids: z.array(SnowflakeType).max(SOVERIX_WORD_FILTER_MAX_EXEMPT),
	entries: z.object({
		add: z
			.array(z.object({text: EntryText, mode: EntryMode, action: EntryAction, timeout_minutes: EntryTimeout}))
			.max(SOVERIX_WORD_FILTER_MAX_ENTRIES),
		change: z
			.array(z.object({id: EntryId, mode: EntryMode, action: EntryAction, timeout_minutes: EntryTimeout}))
			.max(SOVERIX_WORD_FILTER_MAX_ENTRIES),
		remove: z.array(EntryId).max(SOVERIX_WORD_FILTER_MAX_ENTRIES),
	}),
	allowed: z.object({
		add: z.array(EntryText).max(SOVERIX_WORD_FILTER_MAX_ALLOWED),
		remove: z.array(EntryId).max(SOVERIX_WORD_FILTER_MAX_ALLOWED),
	}),
});
export type SoverixWordFilterUpdateRequest = z.infer<typeof SoverixWordFilterUpdateRequest>;
/** What a client sends: snowflakes as strings. */
export type SoverixWordFilterUpdateBody = z.input<typeof SoverixWordFilterUpdateRequest>;

/** Checks a text against the unsaved settings. Nothing is stored or sent. */
export const SoverixWordFilterTestRequest = z.object({
	text: z.string().max(SOVERIX_WORD_FILTER_TEST_MAX_LENGTH),
	settings: SoverixWordFilterUpdateRequest,
});
export type SoverixWordFilterTestRequest = z.infer<typeof SoverixWordFilterTestRequest>;
export type SoverixWordFilterTestBody = z.input<typeof SoverixWordFilterTestRequest>;

export interface SoverixWordFilterEntry {
	id: string;
	text: string;
	mode: SoverixWordFilterMode;
	action: SoverixWordFilterAction | null;
	/** For the timeout action. null: the timeout length of the community. */
	timeout_minutes: number | null;
}

export interface SoverixWordFilterAllowedWord {
	id: string;
	text: string;
}

export interface SoverixWordFilterSettings {
	enabled: boolean;
	log_channel_id: string | null;
	/** The log shows the rule and what it found. Both stay masked where @everyone can read the log. */
	log_full_words: boolean;
	action: SoverixWordFilterAction;
	/** For every timeout rule without a length of its own. */
	timeout_minutes: number;
	escalation: SoverixWordFilterEscalation;
	accents: boolean;
	/** The nicknames that members give themselves. */
	check_nicknames: boolean;
	/** Threads and forum posts. */
	check_thread_names: boolean;
	check_webhooks: boolean;
	exempt_moderators: boolean;
	exempt_role_ids: Array<string>;
	exempt_channel_ids: Array<string>;
	entries: Array<SoverixWordFilterEntry>;
	allowed: Array<SoverixWordFilterAllowedWord>;
}

export interface SoverixWordFilterResponse extends SoverixWordFilterSettings {
	/** log_missing: the log channel is gone. log_public: @everyone can read it. */
	warnings: Array<'log_missing' | 'log_public'>;
}

/** What happened to the member besides the blocked message. */
export interface SoverixWordFilterOutcome {
	/** Warnings in the window, this one included. null: this match was no warning. */
	warnings: number | null;
	/** The warning that brings a timeout. null: the escalation is off. */
	warning_limit: number | null;
	/**
	 * kept: a longer timeout was already running. protected: the owner and administrators are never timed out.
	 * failed: something went wrong, see the log of the API.
	 */
	timeout: 'applied' | 'kept' | 'protected' | 'failed' | null;
	timeout_minutes: number | null;
}

export const SoverixWordFilterWarningsQuery = z.object({
	page: z.coerce.number().int().min(1).max(1_000_000).default(1),
});

/** The warnings of a member that still count. The times are null when there is none. */
export interface SoverixWordFilterMemberWarnings {
	count: number;
	last_at: string | null;
	/** When the oldest one ends. */
	next_expires_at: string | null;
	/** When the last one ends. */
	expires_at: string | null;
}

export interface SoverixWordFilterWarnedMember extends SoverixWordFilterMemberWarnings {
	user_id: string;
	/** null: the account is gone. */
	user: UserPartialResponse | null;
}

export interface SoverixWordFilterWarningsPage {
	/** Members with a warning. */
	total: number;
	page: number;
	pages: number;
	/** The warning that brings a timeout. null: the escalation is off. */
	limit: number | null;
	members: Array<SoverixWordFilterWarnedMember>;
}

export interface SoverixWordFilterWarningsResetResponse {
	cleared: number;
}

/** A member whom the word filter timed out, while the timeout runs. */
export interface SoverixWordFilterTimedOutMember {
	user_id: string;
	/** null: the account is gone. */
	user: UserPartialResponse | null;
	/** The end as it is now: a moderator may have changed it. */
	until: string;
	/** Whether the reader may end it. */
	removable: boolean;
}

export interface SoverixWordFilterTimeoutsPage {
	total: number;
	page: number;
	pages: number;
	members: Array<SoverixWordFilterTimedOutMember>;
}

export interface SoverixWordFilterTestMatch {
	text: string;
	mode: SoverixWordFilterMode;
	/** The action that would be taken, with the default filled in. */
	action: SoverixWordFilterAction;
	/** null: not a timeout. */
	timeout_minutes: number | null;
	form: SoverixWordFilterForm;
}

export interface SoverixWordFilterTestResponse {
	/** What would happen to the message. null: it would go out, and nobody would be told. */
	action: SoverixWordFilterAction | null;
	matches: Array<SoverixWordFilterTestMatch>;
	/** The text as the filter read it, every different form once. */
	forms: Array<{form: SoverixWordFilterForm; text: string}>;
	/** An allowed word let the text through. */
	allowed: boolean;
}
