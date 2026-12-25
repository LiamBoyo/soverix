// SPDX-License-Identifier: AGPL-3.0-or-later

import {canonicalizeStoredPhrase} from '@app/api/utils/PhraseBlocklistNormalization';
import type {SoverixWordFilterForm} from '@fluxer/constants/src/SoverixWordFilterConstants';
import {transliterate} from 'transliteration';

/*
 * How the word filter reads a text. It starts from the normalization of the phrase bans (compatibility letters, case,
 * invisible characters), but keeps the word boundaries: the compact form of the phrase bans finds words across two
 * ordinary words. Every form is a list of words with one space around each, so a pattern can ask for a boundary.
 */

const COMBINING_MARKS = /\p{M}+/gu;
const NOT_WORD = /[^\p{L}\p{N}]+/gu;
const NOT_ASCII = /[^\p{ASCII}]/u;
/** The accented letters of Hungarian. With the accents on, these are never folded. */
/** The accented Hungarian letters, escaped because the bundle must be ASCII. */
const HUNGARIAN = /([\u00e1\u00e9\u00ed\u00f3\u00f6\u0151\u00fa\u00fc\u0171])/u;
/** Formatting between two letters, like sz**a**r. */
const INNER_MARKUP = /(?<=[\p{L}\p{N}])[*_~|`\\]+(?=[\p{L}\p{N}])/gu;
/**
 * Three or more letters written apart. The Hungarian letters of two or three characters (sz, cs, gy, dzs) are one
 * letter here, so `sz a r` is read like `s z a r`.
 */
const SPACED_LETTERS =
	/(?<= )(?:dzs|[cz][s5]|[sd5]z|[glnt]y|[\p{L}\p{N}])(?: (?:dzs|[cz][s5]|[sd5]z|[glnt]y|[\p{L}\p{N}])){2,}(?= )/gu;
const REPEATED_LETTER = /(\p{L})\1{2,}/gu;
const LEET_WORD = /[\p{L}\p{N}]+/gu;
/** 455ft is a quantity, not a word. */
const QUANTITY = /^\d{2,}\p{L}+$/u;
const LEET: Readonly<Record<string, string>> = {'0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's'};

const MENTION = /<(?:@[!&]?|#|\/[^:>]*:|t:)\d+(?::\w+)?>/gu;
// eslint-disable-next-line fluxer/no-message-syntax-scan -- the name of an emoji is seen by everyone, its id is not
const CUSTOM_EMOJI = /<a?:(\w+):\d+>/gu;

export interface SoverixWordFilterText {
	form: SoverixWordFilterForm;
	text: string;
}

const pad = (value: string) => ` ${value.replace(NOT_WORD, ' ').trim()} `;

/** Applies `fold` to everything except the Hungarian letters that count. */
function foldParts(value: string, accents: boolean, fold: (part: string) => string): string {
	if (!NOT_ASCII.test(value)) return value;
	if (!accents) return fold(value);
	return value
		.split(HUNGARIAN)
		.map((part, index) => (index % 2 === 1 || part === '' ? part : fold(part)))
		.join('');
}

const stripMarks = (part: string) => part.normalize('NFKD').replace(COMBINING_MARKS, '');
const toLatin = (part: string) => stripMarks(transliterate(stripMarks(part)).toLowerCase());

export const plainSoverixWords = (canonical: string, accents: boolean) =>
	pad(foldParts(canonical, accents, stripMarks));

export const latinSoverixWords = (canonical: string, accents: boolean) =>
	pad(foldParts(canonical.replace(INNER_MARKUP, ''), accents, toLatin));

function foldLeet(words: string): string {
	return words.replace(LEET_WORD, (word) =>
		/\p{L}/u.test(word) && !QUANTITY.test(word) ? word.replace(/[01345]/gu, (digit) => LEET[digit]!) : word,
	);
}

/** Also without the first letter: in `ez a s z ó` the article is not a part of the word. */
function joinSpacedLetters(words: string): string {
	return words.replace(SPACED_LETTERS, (run) => {
		const letters = run.split(' ');
		const joined = letters.join('');
		return letters.length > 3 ? `${joined} ${letters.slice(1).join('')}` : joined;
	});
}

/** Case and compatibility letters unified, mentions and ids removed. */
export function canonicalSoverixText(text: string): string {
	return canonicalizeStoredPhrase(text.replace(MENTION, ' ').replace(CUSTOM_EMOJI, ' $1 ').replace(/\s+/gu, ' '));
}

/** Every different form of the text, in the order of SOVERIX_WORD_FILTER_FORMS. */
export function soverixWordFilterForms(canonical: string, accents: boolean): Array<SoverixWordFilterText> {
	const forms: Array<SoverixWordFilterText> = [];
	const add = (form: SoverixWordFilterForm, text: string) => {
		if (text.trim() !== '' && !forms.some((other) => other.form !== 'raw' && other.text === text)) {
			forms.push({form, text});
		}
	};
	add('raw', canonical);
	add('plain', plainSoverixWords(canonical, accents));
	const latin = latinSoverixWords(canonical, accents);
	add('lookalike', latin);
	const leet = foldLeet(latin);
	add('leet', leet);
	const spaced = foldLeet(joinSpacedLetters(latin));
	add('spaced', spaced);
	add('repeat', spaced.replace(REPEATED_LETTER, '$1'));
	add('repeat_double', spaced.replace(REPEATED_LETTER, '$1$1'));
	return forms;
}
