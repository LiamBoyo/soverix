// SPDX-License-Identifier: AGPL-3.0-or-later

import {buildPhraseMatchForms} from '@app/api/utils/PhraseBlocklistNormalization';

/*
 * Keeps the name of Sovi, the account that the automation writes with, for Sovi. The blocklist cannot do this: it looks
 * for a part of the text, so "sovi" there would also refuse "Soviet". This one compares whole words.
 */

const RESERVED = 'sovi';

/** Written together with the name, like "SoviBot" or "OfficialSovi". */
const ROLE_WORDS: ReadonlySet<string> = new Set([
	'admin',
	'ai',
	'app',
	'assistant',
	'asszisztens',
	'auto',
	'automation',
	'bot',
	'bots',
	'help',
	'helper',
	'hivatalos',
	'mod',
	'moderator',
	'official',
	'real',
	'rendszer',
	'segito',
	'soverix',
	'staff',
	'support',
	'system',
	'team',
	'the',
]);

/** Digits and signs, and the Cyrillic and Greek letters that the transliteration turns into something else. */
const LOOKALIKES: Readonly<Record<string, string>> = {
	'0': 'o',
	'1': 'i',
	'!': 'i',
	'|': 'i',
	'5': 's',
	$: 's',
	'\u0131': 'i',
	'\u03b9': 'i',
	'\u03bd': 'v',
	'\u03bf': 'o',
	'\u043e': 'o',
	'\u0455': 's',
	'\u0456': 'i',
	'\u0475': 'v',
};

function foldLookalikes(text: string): string {
	return Array.from(text, (char) => LOOKALIKES[char] ?? char).join('');
}

function isReservedWord(word: string): boolean {
	const base = word.replace(/\d+$/, '');
	if (/^sovi+$/.test(base)) return true;
	if (base.startsWith(RESERVED) && ROLE_WORDS.has(base.slice(RESERVED.length))) return true;
	return base.endsWith(RESERVED) && ROLE_WORDS.has(base.slice(0, -RESERVED.length));
}

function hasReservedWord(words: string): boolean {
	return (
		words.split(' ').some(isReservedWord) ||
		// Spelled out: "S.o.v.i", also next to other words.
		/(?:^| )s o v i(?: |$)/.test(words) ||
		// Cut somewhere else, but nothing besides it: "S.ovi".
		words.replaceAll(' ', '') === RESERVED
	);
}

export function isSoverixReservedName(name: string): boolean {
	const forms = buildPhraseMatchForms(name);
	return [forms.words, forms.asciiWords, buildPhraseMatchForms(foldLookalikes(forms.raw)).asciiWords].some(
		hasReservedWord,
	);
}
