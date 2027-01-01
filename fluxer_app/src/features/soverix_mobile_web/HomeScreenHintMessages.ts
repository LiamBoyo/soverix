// SPDX-License-Identifier: AGPL-3.0-or-later

import {i18n} from '@lingui/core';

/*
 * Strings of the banner about notifications on a phone. Like the other Soverix features it ships its own catalog with
 * explicit ids instead of the upstream .po files. None of these texts take values.
 */
const T = {
	banner: {
		en: 'To get notifications on this device, add Soverix to your home screen.',
		hu: 'Ha ezen az eszközön is szeretnél értesítéseket, tedd ki a Soverixet a kezdőképernyőre.',
	},
	how: {en: 'Show me how', hu: 'Hogyan?'},
	title: {en: 'Notifications on this device', hu: 'Értesítések ezen az eszközön'},
	intro: {
		en: 'A page in the browser gets no notifications once you close it. From the home screen Soverix works like an app, and it can notify you.',
		hu: 'A böngészőben megnyitott oldal bezárás után nem kap értesítést. A kezdőképernyőről indítva a Soverix alkalmazásként működik, és értesíteni is tud.',
	},
	ios_1: {
		en: 'Open this page in Safari and tap Share. On newer versions it is in the ••• menu.',
		hu: 'Nyisd meg ezt az oldalt Safariban, és koppints a Megosztás gombra. Újabb verziókon ez a ••• menüben van.',
	},
	ios_2: {
		en: 'Choose “Add to Home Screen”. If you are asked, keep it as a web app.',
		hu: 'Válaszd a „Főképernyőhöz adás” lehetőséget. Ha rákérdez, maradjon webalkalmazás.',
	},
	android_1: {
		en: 'Open the menu of the browser. In Chrome it is the three dots at the top.',
		hu: 'Nyisd meg a böngésző menüjét. Chrome-ban ez a három pont felül.',
	},
	android_2: {
		en: 'Choose “Add to home screen” or “Install”.',
		hu: 'Válaszd a „Hozzáadás a kezdőképernyőhöz” vagy a „Telepítés” lehetőséget.',
	},
	last: {
		en: 'Start Soverix with its new icon, sign in, and turn notifications on there.',
		hu: 'Indítsd el a Soverixet az új ikonjával, lépj be, és ott engedélyezd az értesítéseket.',
	},
	close: {en: 'Got it', hu: 'Értem'},
} satisfies Record<string, {en: string; hu: string}>;
export type HomeScreenHintTextKey = keyof typeof T;

const idOf = (key: string) => `soverix.home-screen-hint.${key}`;

const catalog = (language: 'en' | 'hu') =>
	Object.fromEntries(Object.entries(T).map(([key, text]) => [idOf(key), [text[language]]]));
const EN_MESSAGES = catalog('en');
const HU_MESSAGES = catalog('hu');
const SENTINEL_ID = idOf('title');

export function homeScreenHintText(key: HomeScreenHintTextKey): string {
	return i18n._(idOf(key));
}

function install(): void {
	const locale = i18n.locale;
	if (!locale || Object.hasOwn(i18n.messages, SENTINEL_ID)) return;
	i18n.load(locale, locale === 'hu' || locale.startsWith('hu-') ? HU_MESSAGES : EN_MESSAGES);
}

i18n.on('change', install);
install();
