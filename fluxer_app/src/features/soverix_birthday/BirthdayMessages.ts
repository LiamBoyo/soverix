// SPDX-License-Identifier: AGPL-3.0-or-later

import {i18n} from '@lingui/core';

/*
 * Strings of the date of birth row in the account settings. Like the other Soverix features it ships its own catalog
 * with explicit ids instead of the upstream .po files. None of these texts take values.
 */
const T = {
	title: {en: 'Date of birth', hu: 'Születési dátum'},
	notSet: {
		en: 'Not set. You can enter it once, and only you can see it.',
		hu: 'Nincs megadva. Egyszer adhatod meg, és csak te látod.',
	},
	locked: {
		en: "Only you can see this. It can't be changed. If it's wrong, contact support.",
		hu: 'Csak te látod. Nem módosítható. Ha hibás, írj az ügyfélszolgálatnak!',
	},
	lockLabel: {en: 'Locked', hu: 'Lezárva'},
	add: {en: 'Enter', hu: 'Megadás'},
	modalTitle: {en: 'Enter your date of birth', hu: 'Add meg a születési dátumodat'},
	intro: {
		en: "It's used for the minimum age and to decide which mature content you can see. Nobody else can see it.",
		hu: 'A korhatárhoz és a felnőtt tartalmak megjelenítéséhez használjuk. Rajtad kívül senki nem látja.',
	},
	once: {
		en: "Check it carefully: you can't change it later. If you're under the minimum age, you'll be signed out and your account will be deleted.",
		hu: 'Nézd meg jól, mert később nem módosíthatod! Ha a korhatár alatt vagy, kiléptetünk, és a fiókod törlődik.',
	},
	saved: {en: 'Date of birth saved', hu: 'Születési dátum elmentve'},
} satisfies Record<string, {en: string; hu: string}>;
export type BirthdayTextKey = keyof typeof T;

const idOf = (key: string) => `soverix.birthday.${key}`;

const catalog = (language: 'en' | 'hu') =>
	Object.fromEntries(Object.entries(T).map(([key, text]) => [idOf(key), [text[language]]]));
const EN_MESSAGES = catalog('en');
const HU_MESSAGES = catalog('hu');
const SENTINEL_ID = idOf('title');

export function birthdayText(key: BirthdayTextKey): string {
	return i18n._(idOf(key));
}

function install(): void {
	const locale = i18n.locale;
	if (!locale || Object.hasOwn(i18n.messages, SENTINEL_ID)) return;
	i18n.load(locale, locale === 'hu' || locale.startsWith('hu-') ? HU_MESSAGES : EN_MESSAGES);
}

i18n.on('change', install);
install();
