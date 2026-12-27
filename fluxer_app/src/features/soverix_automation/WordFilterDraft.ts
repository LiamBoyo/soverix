// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SOVERIX_WORD_FILTER_PARTIAL_MIN_LENGTH,
	SOVERIX_WORD_FILTER_TEXT_MAX_LENGTH,
	type SoverixWordFilterMode,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {
	SoverixWordFilterSettings,
	SoverixWordFilterUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';

/** The settings as the editor shows them. A word that was not saved yet has an id from newWordId. */
export type WordFilterDraft = SoverixWordFilterSettings;

let lastId = 0;
/** Never an id of the API: those have no dash. */
export const newWordId = () => `new-${++lastId}`;

const keyOf = (text: string) => text.normalize('NFKC').toLowerCase().trim();

/** Only the differences, see SoverixWordFilterUpdateRequest. */
export function toWordFilterBody(saved: WordFilterDraft, draft: WordFilterDraft): SoverixWordFilterUpdateBody {
	const before = new Map(saved.entries.map((entry) => [entry.id, entry]));
	const kept = new Set(draft.entries.map(({id}) => id));
	const allowedBefore = new Set(saved.allowed.map(({id}) => id));
	const allowedKept = new Set(draft.allowed.map(({id}) => id));
	return {
		enabled: draft.enabled,
		log_channel_id: draft.log_channel_id,
		log_full_words: draft.log_full_words,
		action: draft.action,
		timeout_minutes: draft.timeout_minutes,
		escalation: draft.escalation,
		accents: draft.accents,
		check_nicknames: draft.check_nicknames,
		check_thread_names: draft.check_thread_names,
		check_webhooks: draft.check_webhooks,
		exempt_moderators: draft.exempt_moderators,
		exempt_role_ids: draft.exempt_role_ids,
		exempt_channel_ids: draft.exempt_channel_ids,
		entries: {
			add: draft.entries
				.filter(({id}) => !before.has(id))
				.map(({text, mode, action, timeout_minutes}) => ({text, mode, action, timeout_minutes})),
			change: draft.entries
				.filter((entry) => {
					const old = before.get(entry.id);
					return (
						old !== undefined &&
						(old.mode !== entry.mode || old.action !== entry.action || old.timeout_minutes !== entry.timeout_minutes)
					);
				})
				.map(({id, mode, action, timeout_minutes}) => ({id, mode, action, timeout_minutes})),
			remove: saved.entries.filter(({id}) => !kept.has(id)).map(({id}) => id),
		},
		allowed: {
			add: draft.allowed.filter(({id}) => !allowedBefore.has(id)).map(({text}) => text),
			remove: saved.allowed.filter(({id}) => !allowedKept.has(id)).map(({id}) => id),
		},
	};
}

export function isWordFilterChanged(saved: WordFilterDraft, draft: WordFilterDraft): boolean {
	const body = toWordFilterBody(saved, draft);
	const lists = [body.entries.add, body.entries.change, body.entries.remove, body.allowed.add, body.allowed.remove];
	const simple = ({
		entries: _entries,
		allowed: _allowed,
		exempt_role_ids,
		exempt_channel_ids,
		...rest
	}: WordFilterDraft) =>
		JSON.stringify([
			rest.enabled,
			rest.log_channel_id,
			rest.log_full_words,
			rest.action,
			rest.timeout_minutes,
			Object.values(rest.escalation),
			rest.accents,
			rest.check_nicknames,
			rest.check_thread_names,
			rest.check_webhooks,
			rest.exempt_moderators,
			[...exempt_role_ids].sort(),
			[...exempt_channel_ids].sort(),
		]);
	return lists.some((list) => list.length > 0) || simple(saved) !== simple(draft);
}

export interface ParsedWords {
	words: Array<string>;
	/** How many were in the list already, or twice in the text. */
	skipped: number;
	refused: Array<string>;
}

/** Splits a pasted list at line breaks, commas and semicolons. */
export function parseWords(
	text: string,
	existing: ReadonlyArray<{text: string}>,
	mode: SoverixWordFilterMode,
	limit: number,
): ParsedWords {
	const known = new Set(existing.map((word) => keyOf(word.text)));
	const result: ParsedWords = {words: [], skipped: 0, refused: []};
	for (const word of text.split(/[\n,;]+/u).map((part) => part.trim())) {
		if (word === '') continue;
		const key = keyOf(word);
		if (known.has(key)) {
			result.skipped += 1;
			continue;
		}
		const short = mode !== 'word' && Array.from(key).length < SOVERIX_WORD_FILTER_PARTIAL_MIN_LENGTH;
		if (short || word.length > SOVERIX_WORD_FILTER_TEXT_MAX_LENGTH || existing.length + result.words.length >= limit) {
			result.refused.push(word);
			continue;
		}
		known.add(key);
		result.words.push(word);
	}
	return result;
}
