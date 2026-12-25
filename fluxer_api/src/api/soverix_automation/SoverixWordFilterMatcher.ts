// SPDX-License-Identifier: AGPL-3.0-or-later

import {soverixWordFilterExcerpt} from '@app/api/soverix_automation/SoverixWordFilterExcerpt';
import {
	canonicalSoverixText,
	latinSoverixWords,
	plainSoverixWords,
	type SoverixWordFilterText,
	soverixWordFilterForms,
} from '@app/api/soverix_automation/SoverixWordFilterForms';
import {SubstringMatcher} from '@app/api/utils/SubstringMatcher';
import {
	SOVERIX_WORD_FILTER_PARTIAL_MIN_LENGTH,
	SOVERIX_WORD_FILTER_TIMEOUT_DEFAULT_MINUTES,
	type SoverixWordFilterAction,
	type SoverixWordFilterForm,
	type SoverixWordFilterMode,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {
	SoverixWordFilterEntry,
	SoverixWordFilterSettings,
	SoverixWordFilterTestResponse,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';

/** Punctuation inside an entry (u.s.a, well-known) is a word boundary. Any other symbol makes it a raw entry (c++). */
const INNER_PUNCTUATION = /(?<=[\p{L}\p{N}])[-'\u2019._/]+(?=[\p{L}\p{N}])/gu;
const SYMBOL = /[^\p{L}\p{N}\p{M}\s]/u;
const WORD_CHARACTER = /[\p{L}\p{N}\p{M}]/u;

/** Higher is stricter. */
const SEVERITY: Readonly<Record<SoverixWordFilterAction, number>> = {log: 0, block: 1, warn: 2, timeout: 3};

interface CompiledEntry {
	entry: SoverixWordFilterEntry;
	action: SoverixWordFilterAction;
	/** null: not a timeout. */
	timeoutMinutes: number | null;
	raw: boolean;
	/** What to look for in the forms. Empty when the entry has nothing to compare. */
	patterns: Array<string>;
}

export interface SoverixWordFilterMatch {
	entry: SoverixWordFilterEntry;
	action: SoverixWordFilterAction;
	timeoutMinutes: number | null;
	form: SoverixWordFilterForm;
}

export interface SoverixWordFilterFound extends SoverixWordFilterMatch {
	/** The whole text it was found in. */
	text: string;
}

type MatcherSettings = Pick<SoverixWordFilterSettings, 'action' | 'accents' | 'entries' | 'allowed'> &
	Partial<Pick<SoverixWordFilterSettings, 'timeout_minutes'>>;

type Sanction = Pick<CompiledEntry, 'action' | 'timeoutMinutes'>;

/** Strictest first. */
const compareSanctions = (a: Sanction, b: Sanction) =>
	SEVERITY[b.action] - SEVERITY[a.action] || (b.timeoutMinutes ?? 0) - (a.timeoutMinutes ?? 0);

function bounded(words: string, mode: SoverixWordFilterMode): string {
	if (mode === 'word') return words;
	return mode === 'prefix' ? words.trimEnd() : words.trim();
}

function entryPatterns(
	text: string,
	mode: SoverixWordFilterMode,
	accents: boolean,
): Pick<CompiledEntry, 'raw' | 'patterns'> {
	const canonical = canonicalSoverixText(text).replace(INNER_PUNCTUATION, ' ');
	if (SYMBOL.test(canonical)) return {raw: true, patterns: [canonicalSoverixText(text)]};
	const words = [plainSoverixWords(canonical, accents), latinSoverixWords(canonical, accents)];
	return {
		raw: false,
		patterns: [...new Set(words.filter((form) => form.trim() !== '').map((form) => bounded(form, mode)))],
	};
}

/** Whether the filter can use this text, and it does not stop too much. */
export function isSoverixWordFilterEntryValid(text: string, mode: SoverixWordFilterMode): boolean {
	const {raw, patterns} = entryPatterns(text, mode, true);
	if (patterns.length === 0 || patterns.some((pattern) => pattern.trim() === '')) return false;
	return raw || mode === 'word' || patterns.some((it) => it.trim().length >= SOVERIX_WORD_FILTER_PARTIAL_MIN_LENGTH);
}

/** Two entries with the same key are the same word. */
export const soverixWordFilterKey = (text: string) => canonicalSoverixText(text);

/** A symbol at the edge of the pattern is a boundary by itself. */
function rawIncludes(text: string, pattern: string, mode: SoverixWordFilterMode): boolean {
	const characters = Array.from(pattern);
	const needsStart = mode !== 'contains' && WORD_CHARACTER.test(characters[0]!);
	const needsEnd = mode === 'word' && WORD_CHARACTER.test(characters.at(-1)!);
	for (let at = text.indexOf(pattern); at !== -1; at = text.indexOf(pattern, at + 1)) {
		const before = Array.from(text.slice(Math.max(0, at - 2), at)).at(-1) ?? ' ';
		const after = Array.from(text.slice(at + pattern.length, at + pattern.length + 2))[0] ?? ' ';
		if (!(needsStart && WORD_CHARACTER.test(before)) && !(needsEnd && WORD_CHARACTER.test(after))) return true;
	}
	return false;
}

/** The settings of one community, ready to check messages. */
export class SoverixWordFilterMatcher {
	private readonly entries: Array<CompiledEntry>;
	private readonly allowed: Array<string>;
	private readonly accents: boolean;
	private readonly words: SubstringMatcher | null;
	private readonly raw: SubstringMatcher | null;

	constructor(settings: MatcherSettings) {
		this.accents = settings.accents;
		const defaultMinutes = settings.timeout_minutes ?? SOVERIX_WORD_FILTER_TIMEOUT_DEFAULT_MINUTES;
		// In this order the first match is the strictest one.
		this.entries = settings.entries
			.map((entry) => {
				const action = entry.action ?? settings.action;
				return {
					entry,
					action,
					timeoutMinutes: action === 'timeout' ? (entry.timeout_minutes ?? defaultMinutes) : null,
					...entryPatterns(entry.text, entry.mode, settings.accents),
				};
			})
			.filter(({patterns}) => patterns.every((pattern) => pattern.trim() !== ''))
			.sort(compareSanctions);
		this.allowed = settings.allowed.map(({text}) => canonicalSoverixText(text)).filter((text) => text !== '');
		const patterns = (raw: boolean) =>
			this.entries.filter((entry) => entry.raw === raw).flatMap((entry) => entry.patterns);
		this.words = SubstringMatcher.fromPatterns(patterns(false));
		this.raw = SubstringMatcher.fromPatterns(patterns(true));
	}

	/** The strictest match in any of the texts. A text without a match costs one pass over each of its forms. */
	find(texts: ReadonlyArray<string>): SoverixWordFilterFound | null {
		let found: SoverixWordFilterFound | null = null;
		for (const text of texts) {
			const canonical = canonicalSoverixText(text);
			if (!this.mayMatch(soverixWordFilterForms(canonical, this.accents))) continue;
			const forms = soverixWordFilterForms(this.withoutAllowed(canonical), this.accents);
			const match = this.matches(forms, 1)[0];
			if (match && (!found || compareSanctions(match, found) < 0)) found = {...match, text};
		}
		return found;
	}

	/** The word or expression of the message that broke the rule, in its own spelling. */
	excerpt({entry, text}: SoverixWordFilterFound): string | null {
		const rules = this.entries.filter((compiled) => compiled.entry === entry);
		return soverixWordFilterExcerpt(text, (part) => {
			const forms = soverixWordFilterForms(this.withoutAllowed(canonicalSoverixText(part)), this.accents);
			return this.matches(forms, 1, rules).length > 0;
		});
	}

	/** Everything the settings page shows about a text. */
	explain(text: string, limit: number): SoverixWordFilterTestResponse {
		const canonical = canonicalSoverixText(text);
		const all = soverixWordFilterForms(canonical, this.accents);
		const matches = this.matches(soverixWordFilterForms(this.withoutAllowed(canonical), this.accents), limit);
		return {
			action: matches[0]?.action ?? null,
			matches: matches.map(({entry, action, timeoutMinutes, form}) => ({
				text: entry.text,
				mode: entry.mode,
				action,
				timeout_minutes: timeoutMinutes,
				form,
			})),
			forms: all.map(({form, text: value}) => ({form, text: value.trim()})),
			allowed: matches.length === 0 && this.matches(all, 1).length > 0,
		};
	}

	private mayMatch(forms: ReadonlyArray<SoverixWordFilterText>): boolean {
		return forms.some(({form, text}) => (form === 'raw' ? this.raw : this.words)?.test(text) === true);
	}

	private matches(
		forms: ReadonlyArray<SoverixWordFilterText>,
		limit: number,
		entries: ReadonlyArray<CompiledEntry> = this.entries,
	): Array<SoverixWordFilterMatch> {
		const matches: Array<SoverixWordFilterMatch> = [];
		for (const {entry, action, timeoutMinutes, raw, patterns} of entries) {
			const hit = forms.find(({form, text}) =>
				raw
					? form === 'raw' && rawIncludes(text, patterns[0]!, entry.mode)
					: form !== 'raw' && patterns.some((pattern) => text.includes(pattern)),
			);
			if (hit) matches.push({entry, action, timeoutMinutes, form: hit.form});
			if (matches.length >= limit) break;
		}
		return matches;
	}

	/** Exact spelling, whole words. Runs only after a possible match. */
	private withoutAllowed(canonical: string): string {
		let text = canonical;
		for (const word of this.allowed) {
			let from = 0;
			for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, from)) {
				from = at + word.length;
				if (!rawIncludes(text.slice(Math.max(0, at - 2), from + 2), word, 'word')) continue;
				// The bar keeps the neighbours apart. It is no part of any word.
				text = `${text.slice(0, at)} | ${text.slice(from)}`;
				from = at + 3;
			}
		}
		return text;
	}
}
