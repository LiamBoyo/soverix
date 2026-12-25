// SPDX-License-Identifier: AGPL-3.0-or-later

/** Soverix word filter, a part of the community automation. Shared by the API and the web client. */

/**
 * word: the whole word. prefix: the start of a word, for languages that add endings. contains: anywhere in a word.
 * The first one is the default.
 */
export const SOVERIX_WORD_FILTER_MODES = ['word', 'prefix', 'contains'] as const;
export type SoverixWordFilterMode = (typeof SOVERIX_WORD_FILTER_MODES)[number];

/** block: the message is not created. log: it goes out, and only the log channel hears about it. */
export const SOVERIX_WORD_FILTER_ACTIONS = ['block', 'log'] as const;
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
} as const;

/** Audit log change keys (action GUILD_UPDATE). The words themselves are always masked there. */
export const SOVERIX_WORD_FILTER_AUDIT_KEYS = {
	enabled: 'soverix_words_enabled',
	log_channel_id: 'soverix_words_log_channel_id',
	action: 'soverix_words_action',
	accents: 'soverix_words_accents',
	exempt_moderators: 'soverix_words_exempt_moderators',
	exempt_role_ids: 'soverix_words_exempt_role_ids',
	exempt_channel_ids: 'soverix_words_exempt_channel_ids',
	added: 'soverix_words_added',
	changed: 'soverix_words_changed',
	removed: 'soverix_words_removed',
	allowed: 'soverix_words_allowed',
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
