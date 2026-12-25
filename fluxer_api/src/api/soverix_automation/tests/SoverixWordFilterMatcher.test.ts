// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	isSoverixWordFilterEntryValid,
	SoverixWordFilterMatcher,
} from '@app/api/soverix_automation/SoverixWordFilterMatcher';
import {
	maskSoverixWord,
	type SoverixWordFilterAction,
	type SoverixWordFilterMode,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import {describe, expect, test} from 'vitest';

interface Options {
	accents?: boolean;
	allowed?: Array<string>;
}

type Entry = [text: string, mode?: SoverixWordFilterMode, action?: SoverixWordFilterAction];

const matcher = (entries: Array<Entry>, {accents = true, allowed = []}: Options = {}) =>
	new SoverixWordFilterMatcher({
		action: 'block',
		accents,
		entries: entries.map(([text, mode = 'word', action], index) => ({
			id: String(index),
			text,
			mode,
			action: action ?? null,
			timeout_minutes: null,
		})),
		allowed: allowed.map((text, index) => ({id: String(index), text})),
	});
/** The form that caught the text, or null. */
const caught = (entry: Entry, text: string, options?: Options) => matcher([entry], options).find([text])?.form ?? null;

describe('Soverix word filter matcher', () => {
	test.each<[string, SoverixWordFilterMode, string, string | null]>([
		// Never across two ordinary words.
		['szar', 'word', 'mesz arany', null],
		['szar', 'contains', 'mesz arany', null],
		['szar', 'contains', 'mesz-arany', null],
		// The Scunthorpe problem: only the part of a word mode has it.
		['cunt', 'word', 'Scunthorpe', null],
		['cunt', 'prefix', 'Scunthorpe', null],
		['cunt', 'contains', 'Scunthorpe', 'plain'],
		// Endings.
		['kurva', 'word', 'kurvák', null],
		['kurv', 'prefix', 'azok a kurvák', 'plain'],
		['kurv', 'prefix', 'lekurvázta', null],
		['kurv', 'contains', 'lekurvázta', 'plain'],
		['szar', 'word', 'szarvas', null],
		['szar', 'word', 'Ez SZAR!', 'plain'],
		// Digits.
		['fasz', 'word', 'f4sz', 'leet'],
		['fasz', 'word', 'F45Z', 'leet'],
		['kurva', 'word', 'kurv4', 'leet'],
		['ass', 'contains', '455 Ft', null],
		['ass', 'contains', '455Ft', null],
		['ass', 'word', '455', null],
		['1488', 'word', 'a 1488 az', 'plain'],
		['1488', 'contains', 'szia <@1488000000001488> <#14881488> <:mosoly:1488>', null],
		// Repeated letters.
		['fasz', 'word', 'faaasz', 'repeat'],
		['fasz', 'word', 'fffaaaasssszzz', 'repeat'],
		['fasz', 'word', 'faasz', null],
		['fasz', 'word', 'f444sz', 'repeat'],
		['segg', 'word', 'segg', 'plain'],
		['segg', 'word', 'seg', null],
		['segg', 'word', 'segggg', 'repeat_double'],
		// Letters written apart.
		['szar', 'word', 's z a r', 'spaced'],
		['szar', 'word', 'ez egy s.z.a.r!', 'spaced'],
		['szar', 'word', 'ez a s z a r', 'spaced'],
		['szar', 'word', 's z 4 r', 'spaced'],
		// The Hungarian letters of two or three characters count as one.
		['szar', 'word', 'sz a r', 'spaced'],
		['szar', 'word', 'SZ.A.R', 'spaced'],
		['szar', 'word', 'ez a sz a r', 'spaced'],
		['szar', 'word', '5z 4 r', 'spaced'],
		['fasz', 'word', 'f a sz', 'spaced'],
		['picsa', 'word', 'p i cs a', 'spaced'],
		['dzsuva', 'word', 'dzs u v a', 'spaced'],
		['szar', 'word', 'sz a rizs', null],
		['szar', 'word', 'mesz a r', null],
		['szar', 'contains', 'az asz a rend', null],
		['szar', 'word', 'sz**a**r', 'lookalike'],
		['szar', 'word', '||szar||', 'plain'],
		// Look-alike letters.
		['szar', 'word', 'szаr', 'lookalike'],
		['szar', 'word', 'ｓｚａｒ', 'plain'],
		['szar', 'word', '𝐬𝐳𝐚𝐫', 'plain'],
		['szar', 'word', 's\u200Bz\u200Dar', 'plain'],
		['szar', 'word', 'šzàr', 'plain'],
		['сука', 'word', 'сука', 'plain'],
		// Phrases and line breaks.
		['anyád picsája', 'word', 'az anyád\npicsája', 'plain'],
		['szar', 'word', 'me\nszar', 'plain'],
		['u.s.a', 'word', 'USA vagy U.S.A.', 'plain'],
		// Symbols.
		['c++', 'word', 'a c++ jó', 'raw'],
		['c++', 'word', 'compiler', null],
		['$hit', 'word', 'a hit volt', null],
		['c++', 'word', 'abc++', null],
		['c++', 'contains', 'abc++', 'raw'],
		['🖕', 'word', 'na🖕na', 'raw'],
		['szar', 'word', 'nézd <:szar:123456>', 'plain'],
	])('%s (%s) in "%s": %s', (entry, mode, text, form) => {
		expect(caught([entry, mode], text)).toBe(form);
	});

	test('the Hungarian accents are letters of their own, unless they are turned off', () => {
		for (const [entry, text] of [
			['szar', 'szár'],
			['kós', 'kos'],
			['kos', 'kós'],
			['kör', 'kór'],
			['tüzer', 'tűzér'],
		] as const) {
			expect(caught([entry], text)).toBeNull();
			expect(caught([entry], text, {accents: false})).not.toBeNull();
		}
		expect(caught(['szár'], 'SZÁR')).toBe('plain');
		// Decomposed and composed spelling is the same letter.
		expect(caught(['kós'], 'ko\u0301s')).toBe('plain');
		expect(caught(['őrült'], 'őőőrült')).toBe('repeat');
		// Marks of other languages are folded in both settings.
		expect(caught(['szar'], 'szär')).toBe('plain');
	});

	test('an allowed word lets only its own spelling through', () => {
		const options = {allowed: ['Scunthorpe', 'szár'], accents: false};
		expect(caught(['cunt', 'contains'], 'SCUNTHORPE szép', options)).toBeNull();
		expect(caught(['cunt', 'contains'], 'Scunthorpe cunt', options)).toBe('plain');
		expect(caught(['cunt', 'contains'], 'Scunthorpes', options)).toBe('plain');
		expect(caught(['szar'], 'a szár, szár', options)).toBeNull();
		expect(caught(['szar'], 'szar szár', options)).toBe('plain');
	});

	test('the strictest entry decides', () => {
		const filter = matcher([
			['alma', 'word', 'log'],
			['körte', 'word', 'block'],
		]);
		expect(filter.find(['alma'])?.action).toBe('log');
		expect(filter.find(['alma körte'])?.action).toBe('block');
		expect(filter.find(['alma', 'körte'])?.action).toBe('block');
		expect(filter.find(['barack', ''])).toBeNull();
		expect(matcher([]).find(['alma'])).toBeNull();
	});

	test('explains which entry and which form caught the text', () => {
		const filter = matcher([['fasz'], ['cunt', 'contains', 'log']], {allowed: ['Scunthorpe']});
		expect(filter.explain('F4aaSZ Scunthorpe', 10)).toEqual({
			action: 'block',
			matches: [{text: 'fasz', mode: 'word', action: 'block', timeout_minutes: null, form: 'repeat'}],
			forms: [
				{form: 'raw', text: 'f4aasz scunthorpe'},
				{form: 'plain', text: 'f4aasz scunthorpe'},
				{form: 'leet', text: 'faaasz scunthorpe'},
				{form: 'repeat', text: 'fasz scunthorpe'},
				{form: 'repeat_double', text: 'faasz scunthorpe'},
			],
			allowed: false,
		});
		expect(filter.explain('Scunthorpe', 10)).toMatchObject({action: null, matches: [], allowed: true});
		expect(filter.explain('szia', 10)).toMatchObject({action: null, matches: [], allowed: false});
	});

	test('refuses entries that cannot work or would stop too much', () => {
		expect(isSoverixWordFilterEntryValid('ab', 'word')).toBe(true);
		expect(isSoverixWordFilterEntryValid('ab', 'prefix')).toBe(false);
		expect(isSoverixWordFilterEntryValid('ab', 'contains')).toBe(false);
		expect(isSoverixWordFilterEntryValid('abc', 'contains')).toBe(true);
		expect(isSoverixWordFilterEntryValid('c++', 'contains')).toBe(true);
		expect(isSoverixWordFilterEntryValid('\u200B', 'word')).toBe(false);
	});

	test('masks words', () => {
		expect(maskSoverixWord('kurva')).toBe('k***a');
		expect(maskSoverixWord('szar az anyád')).toBe('s**r ** a***d');
		expect(maskSoverixWord('ass')).toBe('a**');
	});

	test('stays fast with a full list and a long message', () => {
		const words = Array.from({length: 500}, (_, index) => `tiltott${index.toString(36)}szó`);
		const filter = matcher(words.map((word): Entry => [word]));
		const text = 'Szia mindenkinek, ma este megint játszunk valamit? Árvíztűrő tükörfúrógép 😀 '
			.repeat(60)
			.slice(0, 4000);
		const samples: Array<number> = [];
		for (let run = 0; run < 200; run++) {
			const start = performance.now();
			expect(filter.find([text])).toBeNull();
			samples.push(performance.now() - start);
		}
		// Far above the usual time, so a busy machine does not fail it.
		expect(samples.sort((a, b) => a - b)[100]!).toBeLessThan(25);
		for (const hostile of [
			'a '.repeat(2000),
			'sz '.repeat(1333),
			'*a'.repeat(2000),
			'<'.repeat(4000),
			'á'.repeat(4000),
			'4'.repeat(3999),
		]) {
			const start = performance.now();
			filter.find([hostile]);
			expect(performance.now() - start).toBeLessThan(250);
		}
	});

	test('the strictest rule wins, wherever it is in the message', () => {
		const strict = matcher([
			['alma', 'word', 'log'],
			['korte', 'word', 'block'],
			['barack', 'word', 'warn'],
			['dinnye', 'word', 'timeout'],
		]);
		const action = (...texts: Array<string>) => strict.find(texts)?.action;
		expect(action('alma', 'korte')).toBe('block');
		expect(action('korte barack alma')).toBe('warn');
		expect(action('barack', 'dinnye', 'korte')).toBe('timeout');
		expect(action('alma')).toBe('log');
	});

	test('a timeout rule has its own length or the common one, and the longer one wins', () => {
		const entry = (text: string, timeout_minutes: number | null) => ({
			id: text,
			text,
			mode: 'word' as const,
			action: 'timeout' as const,
			timeout_minutes,
		});
		const filter = new SoverixWordFilterMatcher({
			action: 'block',
			timeout_minutes: 30,
			accents: true,
			entries: [entry('alma', null), entry('korte', 600)],
			allowed: [],
		});
		expect(filter.find(['alma'])?.timeoutMinutes).toBe(30);
		expect(filter.find(['alma', 'korte'])?.timeoutMinutes).toBe(600);
	});

	test.each<[string, SoverixWordFilterMode, string, string]>([
		['szar', 'word', 'ez egy nagy sz4r, komolyan', 'sz4r'],
		['szar', 'word', 'jó,sz**a**r!nem', 'sz**a**r'],
		['szar', 'word', 'na ez s z a r volt', 's z a r'],
		['szar', 'word', 'ez s.z.a.r volt', 's.z.a.r'],
		['szar', 'word', 'na ez sz a r volt', 'sz a r'],
		['kurv', 'prefix', 'azok a KURVÁK mind', 'KURVÁK'],
		['fasz', 'word', 'te faaasz és még egy fasz', 'faaasz'],
		['csúnya szó', 'word', 'milyen csúnya   szó ez', 'csúnya szó'],
		['c++', 'word', 'a c++ nyelv', 'c++'],
		['szar', 'word', 'nézd <:szar:123456> itt', ':szar:'],
		['szar', 'word', 'sz\u200bar ember', 'szar'],
	])('the excerpt of %s (%s) in "%s" is "%s"', (text, mode, message, expected) => {
		const filter = matcher([[text, mode]]);
		expect(filter.excerpt(filter.find(['szia', message])!)).toBe(expected);
	});

	test('the excerpt is the part that broke the rule, not an allowed word', () => {
		const filter = matcher([['szar', 'contains']], {allowed: ['szarvas']});
		expect(filter.excerpt(filter.find(['titkos szarvas és leszarom'])!)).toBe('leszarom');
	});

	test('the excerpt is never longer than 50 characters', () => {
		const filter = matcher([['szar', 'contains']]);
		const found = filter.excerpt(filter.find([`eleje ${'x'.repeat(80)}szar vége`])!)!;
		expect(Array.from(found)).toHaveLength(50);
		expect(found.endsWith('\u2026')).toBe(true);
	});

	test('the excerpt of a long message is fast', () => {
		const filter = matcher(Array.from({length: 500}, (_, index): Entry => [`szo${index}x`]));
		const found = filter.find([`${'lorem ipsum '.repeat(160)}szo499x ${'dolor sit '.repeat(190)}`])!;
		const start = performance.now();
		expect(filter.excerpt(found)).toBe('szo499x');
		expect(performance.now() - start).toBeLessThan(200);
	});
});
