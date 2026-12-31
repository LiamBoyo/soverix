// SPDX-License-Identifier: AGPL-3.0-or-later

import {SOVERIX_ANSWER_MAX_LENGTH, type SoverixQuestionType} from '@fluxer/constants/src/SoverixApplicationConstants';

/* What the web client and the API decide the same way about an application. Pure. */

interface Question {
	type: SoverixQuestionType;
	required: boolean;
	options: ReadonlyArray<string>;
}

/** A text, or the chosen options. */
export type SoverixAnswer = string | ReadonlyArray<string> | null;

/** The answer as it is kept: trimmed, options in the order of the question, null for nothing. */
export function normalizeSoverixAnswer({type, options}: Question, answer: SoverixAnswer | undefined): SoverixAnswer {
	if (answer === undefined || answer === null) return null;
	if (type === 'short' || type === 'long') return typeof answer === 'string' ? answer.trim() || null : null;
	const chosen = typeof answer === 'string' ? [answer] : answer;
	const known = options.filter((option) => chosen.includes(option));
	return known.length > 0 ? known : null;
}

export type SoverixAnswerProblem = 'missing' | 'too_long' | 'not_an_option' | 'too_many';

/** null: the answer is fine. */
export function findSoverixAnswerProblem(
	question: Question,
	answer: SoverixAnswer | undefined,
): SoverixAnswerProblem | null {
	const {type, required, options} = question;
	const kept = normalizeSoverixAnswer(question, answer);
	if (Array.isArray(answer) || (typeof answer === 'string' && (type === 'single' || type === 'multiple'))) {
		if (type === 'short' || type === 'long') return 'not_an_option';
		const chosen = typeof answer === 'string' ? [answer] : (answer as ReadonlyArray<string>);
		if (chosen.some((option) => !options.includes(option))) return 'not_an_option';
		if (type === 'single' && chosen.length > 1) return 'too_many';
	}
	if (kept === null) return required ? 'missing' : null;
	if ((type === 'short' || type === 'long') && kept.length > SOVERIX_ANSWER_MAX_LENGTH[type]) return 'too_long';
	return null;
}

/*
 * Words of a question that asks for something nobody should have to write down. Only a warning: a list like this can
 * be worked around, and it can be wrong. Compared without accents, at the start of a word.
 */
const SENSITIVE_WORDS = [
	'password',
	'passcode',
	'2fa',
	'recovery code',
	'credit card',
	'card number',
	'bank account',
	'home address',
	'street address',
	'where do you live',
	'phone number',
	'id card',
	'id number',
	'passport',
	'social security',
	'tax number',
	'diagnos',
	'illness',
	'medical',
	'religion',
	'sexual orientation',
	'jelszo',
	'jelszav',
	'belepesi kod',
	'bankkartya',
	'kartyaszam',
	'bankszamla',
	'lakcim',
	'hol laksz',
	'telefonszam',
	'szemelyi',
	'utlevel',
	'taj szam',
	'taj-szam',
	'adoszam',
	'adoazonosito',
	'diagnoz',
	'betegseg',
	'egeszsegi',
	'vallas',
	'szexualis',
];

export function isSoverixQuestionSensitive(...texts: ReadonlyArray<string>): boolean {
	const text = ` ${texts.join(' ')}`
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}-]+/gu, ' ');
	return SENSITIVE_WORDS.some((word) => text.includes(` ${word}`));
}
