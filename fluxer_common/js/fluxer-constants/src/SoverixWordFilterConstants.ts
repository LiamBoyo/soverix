// SPDX-License-Identifier: AGPL-3.0-or-later

/** Soverix word filter, a part of the community automation. Shared by the API and the web client. */

/**
 * word: the whole word. prefix: the start of a word, for languages that add endings. contains: anywhere in a word.
 * The first one is the default.
 */
export const SOVERIX_WORD_FILTER_MODES = ['word', 'prefix', 'contains'] as const;
export type SoverixWordFilterMode = (typeof SOVERIX_WORD_FILTER_MODES)[number];

/**
 * block: the message is not created. warn: blocked, and the member gets a warning. timeout: blocked, and the member is
 * timed out. log: it goes out, and only the log channel hears about it.
 */
export const SOVERIX_WORD_FILTER_ACTIONS = ['block', 'warn', 'timeout', 'log'] as const;
export type SoverixWordFilterAction = (typeof SOVERIX_WORD_FILTER_ACTIONS)[number];

/**
 * The normalized forms of a message, in the order they are checked.
 * raw: only case and look-alike letter variants. It is for entries with symbols, like c++.
 * plain: letters and digits. lookalike: formatting inside words removed, foreign letters written in Latin.
 * leet: digits in words read as letters. spaced: letters written apart joined.
 * repeat: three or more of the same letter shortened to one. repeat_double: shortened to two (segggg is segg).
 */
export const SOVERIX_WORD_FILTER_FORMS = [
	'raw',
	'plain',
	'lookalike',
	'leet',
	'spaced',
	'repeat',
	'repeat_double',
] as const;
export type SoverixWordFilterForm = (typeof SOVERIX_WORD_FILTER_FORMS)[number];

export const SOVERIX_WORD_FILTER_MAX_ENTRIES = 500;
export const SOVERIX_WORD_FILTER_MAX_ALLOWED = 200;
export const SOVERIX_WORD_FILTER_MAX_EXEMPT = 50;
export const SOVERIX_WORD_FILTER_TEXT_MAX_LENGTH = 64;
export const SOVERIX_WORD_FILTER_TEST_MAX_LENGTH = 4000;
/** A shorter prefix or part of a word would stop too many ordinary words. */
export const SOVERIX_WORD_FILTER_PARTIAL_MIN_LENGTH = 3;

/** The part of a message that the log shows. */
export const SOVERIX_WORD_FILTER_EXCERPT_MAX_LENGTH = 50;
/** Four weeks. */
export const SOVERIX_WORD_FILTER_TIMEOUT_MAX_MINUTES = 28 * 24 * 60;
export const SOVERIX_WORD_FILTER_TIMEOUT_DEFAULT_MINUTES = 60;
export const SOVERIX_WORD_FILTER_WARNINGS_MIN = 2;
export const SOVERIX_WORD_FILTER_WARNINGS_MAX = 20;
/** 30 days. */
export const SOVERIX_WORD_FILTER_WARNING_HOURS_MAX = 30 * 24;
export const SOVERIX_WORD_FILTER_WARNINGS_PAGE_SIZE = 10;
/** So many warnings within so many hours are a timeout. Every warning counts that long from when it was given. */
export const SOVERIX_WORD_FILTER_DEFAULT_ESCALATION = {
	enabled: false,
	warnings: 3,
	hours: 24,
	timeout_minutes: 60,
} as const;

/** The largest unit that needs no fraction. An hour stays 60 minutes. */
export function splitSoverixMinutes(minutes: number): {count: number; unit: 'minute' | 'hour' | 'day'} {
	if (minutes % 1440 === 0) return {count: minutes / 1440, unit: 'day'};
	if (minutes % 60 === 0 && minutes > 60) return {count: minutes / 60, unit: 'hour'};
	return {count: minutes, unit: 'minute'};
}

export const SoverixWordFilterErrorCodes = {
	/** The message was not sent or edited. */
	BLOCKED: 'SOVERIX_WORD_FILTER_BLOCKED',
	FEATURE_DISABLED: 'SOVERIX_WORD_FILTER_DISABLED',
	CHANNEL_UNAVAILABLE: 'SOVERIX_WORD_FILTER_CHANNEL_UNAVAILABLE',
	CHANNEL_FORBIDDEN: 'SOVERIX_WORD_FILTER_CHANNEL_FORBIDDEN',
	LOG_CHANNEL_NEEDED: 'SOVERIX_WORD_FILTER_LOG_CHANNEL_NEEDED',
	ENTRY_INVALID: 'SOVERIX_WORD_FILTER_ENTRY_INVALID',
	TOO_MANY: 'SOVERIX_WORD_FILTER_TOO_MANY',
	EXEMPTION_INVALID: 'SOVERIX_WORD_FILTER_EXEMPTION_INVALID',
	/** Only who may time out members can let the filter do it. */
	TIMEOUT_FORBIDDEN: 'SOVERIX_WORD_FILTER_TIMEOUT_FORBIDDEN',
	/** Nobody clears their own warnings, or those of a member above them. The owner may clear all. */
	RESET_FORBIDDEN: 'SOVERIX_WORD_FILTER_RESET_FORBIDDEN',
} as const;

/** What else is checked, every one with a switch of its own. A nickname and a webhook are never punished. */
export const SOVERIX_WORD_FILTER_CHECKS = ['check_nicknames', 'check_thread_names', 'check_webhooks'] as const;
/** Where a word was found, when it was no message of a member. */
export type SoverixWordFilterPlace = 'nickname' | 'thread' | 'webhook';

/** Audit log change keys (action GUILD_UPDATE, the last one MEMBER_UPDATE). The words themselves are always masked there. */
export const SOVERIX_WORD_FILTER_AUDIT_KEYS = {
	enabled: 'soverix_words_enabled',
	log_channel_id: 'soverix_words_log_channel_id',
	log_full_words: 'soverix_words_log_full_words',
	action: 'soverix_words_action',
	timeout_minutes: 'soverix_words_timeout_minutes',
	/** `on 3/24/60`: warnings, hours, minutes. */
	escalation: 'soverix_words_escalation',
	accents: 'soverix_words_accents',
	check_nicknames: 'soverix_words_check_nicknames',
	check_thread_names: 'soverix_words_check_thread_names',
	check_webhooks: 'soverix_words_check_webhooks',
	exempt_moderators: 'soverix_words_exempt_moderators',
	exempt_role_ids: 'soverix_words_exempt_role_ids',
	exempt_channel_ids: 'soverix_words_exempt_channel_ids',
	added: 'soverix_words_added',
	changed: 'soverix_words_changed',
	removed: 'soverix_words_removed',
	allowed: 'soverix_words_allowed',
	/** A moderator cleared the warnings of a member. */
	warnings: 'soverix_words_warnings',
} as const;

/** `kurva` is `k***a`. Every word of a phrase is masked on its own. */
export function maskSoverixWord(text: string): string {
	return text
		.trim()
		.split(/\s+/u)
		.map((word) => {
			const letters = Array.from(word);
			if (letters.length <= 2) return '*'.repeat(letters.length);
			const last = letters.length === 3 ? '*' : letters.at(-1);
			return `${letters[0]}${'*'.repeat(letters.length - 2)}${last}`;
		})
		.join(' ');
}
