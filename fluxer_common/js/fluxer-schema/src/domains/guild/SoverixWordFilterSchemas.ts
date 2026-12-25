// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SOVERIX_WORD_FILTER_ACTIONS,
	SOVERIX_WORD_FILTER_MAX_ALLOWED,
	SOVERIX_WORD_FILTER_MAX_ENTRIES,
	SOVERIX_WORD_FILTER_MAX_EXEMPT,
	SOVERIX_WORD_FILTER_MODES,
	SOVERIX_WORD_FILTER_TEST_MAX_LENGTH,
	SOVERIX_WORD_FILTER_TEXT_MAX_LENGTH,
	type SoverixWordFilterAction,
	type SoverixWordFilterForm,
	type SoverixWordFilterMode,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import {SnowflakeType} from '@fluxer/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

const EntryId = z.string().regex(/^[a-z0-9]{1,16}$/u);
const EntryText = z.string().trim().min(1).max(SOVERIX_WORD_FILTER_TEXT_MAX_LENGTH);
/** null: the default action of the community. */
const EntryAction = z.enum(SOVERIX_WORD_FILTER_ACTIONS).nullable();
const EntryMode = z.enum(SOVERIX_WORD_FILTER_MODES);

/**
 * Only the differences are sent. The instance checks every request body against its own phrase bans, so a stored
 * word that was banned there later must never be needed to save something else.
 */
export const SoverixWordFilterUpdateRequest = z.object({
	enabled: z.boolean(),
	log_channel_id: SnowflakeType.nullable(),
	action: z.enum(SOVERIX_WORD_FILTER_ACTIONS),
	/** The accented letters of Hungarian are letters of their own. */
	accents: z.boolean(),
	exempt_moderators: z.boolean(),
	exempt_role_ids: z.array(SnowflakeType).max(SOVERIX_WORD_FILTER_MAX_EXEMPT),
	exempt_channel_ids: z.array(SnowflakeType).max(SOVERIX_WORD_FILTER_MAX_EXEMPT),
	entries: z.object({
		add: z
			.array(z.object({text: EntryText, mode: EntryMode, action: EntryAction}))
			.max(SOVERIX_WORD_FILTER_MAX_ENTRIES),
		change: z.array(z.object({id: EntryId, mode: EntryMode, action: EntryAction})).max(SOVERIX_WORD_FILTER_MAX_ENTRIES),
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
}

export interface SoverixWordFilterAllowedWord {
	id: string;
	text: string;
}

export interface SoverixWordFilterSettings {
	enabled: boolean;
	log_channel_id: string | null;
	action: SoverixWordFilterAction;
	accents: boolean;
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

export interface SoverixWordFilterTestMatch {
	text: string;
	mode: SoverixWordFilterMode;
	/** The action that would be taken, with the default filled in. */
	action: SoverixWordFilterAction;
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
