// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	findSoverixAnswerProblem,
	isSoverixQuestionSensitive,
	normalizeSoverixAnswer,
} from '@fluxer/constants/src/SoverixApplicationRules';
import {describe, expect, it} from 'vitest';

const text = {type: 'short' as const, required: true, options: []};
const one = {type: 'single' as const, required: false, options: ['a', 'b']};
const many = {...one, type: 'multiple' as const};

describe('an answer of an application', () => {
	it('is kept trimmed, and in the order of the options', () => {
		expect(normalizeSoverixAnswer(text, '  hi ')).toBe('hi');
		expect(normalizeSoverixAnswer(text, '  ')).toBeNull();
		expect(normalizeSoverixAnswer(many, ['b', 'a'])).toEqual(['a', 'b']);
		expect(normalizeSoverixAnswer(one, 'b')).toEqual(['b']);
		expect(normalizeSoverixAnswer(many, [])).toBeNull();
	});

	it('is checked by what the question allows', () => {
		expect(findSoverixAnswerProblem(text, ' ')).toBe('missing');
		expect(findSoverixAnswerProblem(text, 'x'.repeat(200))).toBeNull();
		expect(findSoverixAnswerProblem(text, 'x'.repeat(201))).toBe('too_long');
		expect(findSoverixAnswerProblem(text, ['x'])).toBe('not_an_option');
		expect(findSoverixAnswerProblem(one, undefined)).toBeNull();
		expect(findSoverixAnswerProblem(one, ['c'])).toBe('not_an_option');
		expect(findSoverixAnswerProblem(one, ['a', 'b'])).toBe('too_many');
		expect(findSoverixAnswerProblem(many, ['a', 'b'])).toBeNull();
	});
});

describe('a question that asks for too much', () => {
	it('is found in both languages, by the start of a word', () => {
		for (const question of ['What is your PASSWORD?', 'Mi a telefonsz\u00e1mod?', 'Hol laksz?', 'Mi a jelszavad?']) {
			expect(isSoverixQuestionSensitive(question)).toBe(true);
		}
		for (const question of ['Why do you want to join?', 'Mi\u00e9rt j\u00f6nn\u00e9l?', 'How old is your account?']) {
			expect(isSoverixQuestionSensitive(question)).toBe(false);
		}
	});
});
