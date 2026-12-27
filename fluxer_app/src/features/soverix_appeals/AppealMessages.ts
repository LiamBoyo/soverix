// SPDX-License-Identifier: AGPL-3.0-or-later

import {i18n} from '@lingui/core';

/*
 * Soverix appeal strings. They ship their own catalog with explicit ids instead of the upstream .po files, see
 * TypingStyleMessages. Production has no runtime ICU compiler: the texts are plain, {deadline} is filled in by
 * appealDeadlineText.
 */
const T = {
	intro: {
		en: 'If you think we got this wrong, you can appeal in either of these ways. One is enough:',
		hu: 'Ha szerinted tévedtünk, az alábbi két módon fellebbezhetsz. Elég az egyik:',
	},
	form: {en: 'Form:', hu: 'Űrlap:'},
	email: {en: 'Email:', hu: 'E-mail:'},
	includeWithDecision: {
		en: 'Include your username and the decision ID.',
		hu: 'Írd meg a felhasználóneved és a döntés azonosítóját is.',
	},
	include: {en: 'Include your username.', hu: 'Írd meg a felhasználóneved is.'},
	deadline: {
		en: 'The last day to appeal is {deadline}. Appeals are free, and a person reviews each one.',
		hu: 'A fellebbezés határideje: {deadline}. A fellebbezés ingyenes, és mindegyiket egy ember vizsgálja meg.',
	},
} as const;

export type AppealTextKey = keyof typeof T;

const idOf = (key: string) => `soverix.appeals.${key}`;
const catalog = (language: 'en' | 'hu') =>
	Object.fromEntries(Object.entries(T).map(([key, text]) => [idOf(key), [text[language]]]));
const EN_MESSAGES = catalog('en');
const HU_MESSAGES = catalog('hu');
const SENTINEL_ID = idOf('intro');

export function appealText(key: AppealTextKey): string {
	return i18n._(idOf(key));
}

/** The server formats the date. A Hungarian one ends with a period of its own. */
export function appealDeadlineText(deadline: string): string {
	return appealText('deadline').replace('{deadline}', () => deadline.replace(/\.$/, ''));
}

function install(): void {
	const locale = i18n.locale;
	if (!locale || Object.hasOwn(i18n.messages, SENTINEL_ID)) return;
	i18n.load(locale, locale === 'hu' || locale.startsWith('hu-') ? HU_MESSAGES : EN_MESSAGES);
}

i18n.on('change', install);
install();
