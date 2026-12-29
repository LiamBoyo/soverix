// SPDX-License-Identifier: AGPL-3.0-or-later

import {i18n} from '@lingui/core';

/*
 * Strings of the "What's New" window. Like the other Soverix features it ships its own catalog with explicit ids
 * instead of the upstream .po files. Production has no runtime ICU compiler: only the texts in WITH_VALUES take values.
 */
const T = {
	title: {en: "What's New", hu: 'Újdonságok'},
	loading: {en: 'Loading…', hu: 'Betöltés…'},
	errorLoad: {
		en: "Could not load What's New. Try again later.",
		hu: 'Az újdonságok most nem tölthetők be. Próbáld meg később!',
	},
	errorSave: {en: 'Could not save this setting.', hu: 'Ezt a beállítást nem sikerült menteni.'},
	retry: {en: 'Try again', hu: 'Újra'},
	upToDate: {en: "You're all caught up", hu: 'Mindent láttál'},
	nothing: {en: 'Nothing has been published yet.', hu: 'Még nem jelent meg semmi.'},
	more: {en: 'More ({count})', hu: 'Továbbiak ({count})'},
	earlier: {en: 'Earlier updates', hu: 'Korábbi újdonságok'},
	earlierNone: {en: 'There are no earlier updates.', hu: 'Nincs korábbi újdonság.'},
	earlierMore: {en: 'Show more', hu: 'Továbbiak betöltése'},
	pinned: {en: 'Highlighted', hu: 'Kiemelt'},
	sectionNew: {en: 'New', hu: 'Új'},
	sectionImproved: {en: 'Improved', hu: 'Továbbfejlesztve'},
	sectionFixed: {en: 'Fixed', hu: 'Javítva'},
	sectionImportant: {en: 'Important', hu: 'Fontos'},
	tabLive: {en: 'Published', hu: 'Megjelent'},
	tabDrafts: {en: 'Drafts', hu: 'Piszkozatok'},
	draftsHint: {
		en: 'Only staff can see these. This is how they will look for everyone.',
		hu: 'Ezeket csak a staff látja. Mindenkinél így fognak kinézni.',
	},
	draftsNone: {en: 'There are no drafts.', hu: 'Nincs piszkozat.'},
	draft: {en: 'Draft', hu: 'Piszkozat'},
	scheduled: {en: 'Scheduled: {time}', hu: 'Időzítve: {time}'},
	offHint: {
		en: "What's New is turned off on this instance. Only staff can open this window.",
		hu: 'Az Újdonságok ki van kapcsolva. Ezt az ablakot most csak a staff tudja megnyitni.',
	},
	autoShow: {en: "Show What's New automatically", hu: 'Újdonságok automatikus megjelenítése'},
	autoShowHint: {
		en: 'Opens this window after start when there is something new. Turned off, only a dot tells you.',
		hu: 'Indítás után megnyitja ezt az ablakot, ha van újdonság. Kikapcsolva csak egy pötty jelzi.',
	},
	unread: {en: 'New updates', hu: 'Van új bejegyzés'},
	settingsUnread: {en: 'User settings, new updates', hu: 'Felhasználói beállítások, van új bejegyzés'},
	helpCenter: {en: 'Help Center', hu: 'Súgóközpont'},
	serviceStatus: {en: 'Service status', hu: 'Szolgáltatás állapota'},
	opensInBrowser: {en: 'Opens in your browser', hu: 'A böngészőben nyílik meg'},
} satisfies Record<string, {en: string; hu: string}>;
export type NewsTextKey = keyof typeof T;

const WITH_VALUES: ReadonlySet<string> = new Set(['more', 'scheduled'] satisfies Array<NewsTextKey>);

const idOf = (key: string) => `soverix.news.${key}`;

type CompiledMessage = Array<string | [string]>;

function compile(key: string, text: string): CompiledMessage {
	if (!WITH_VALUES.has(key)) return [text];
	return text
		.split(/(\{\w+\})/u)
		.filter((part) => part !== '')
		.map((part) => (part.startsWith('{') ? [part.slice(1, -1)] : part));
}

const catalog = (language: 'en' | 'hu') =>
	Object.fromEntries(Object.entries(T).map(([key, text]) => [idOf(key), compile(key, text[language])]));
const EN_MESSAGES = catalog('en');
const HU_MESSAGES = catalog('hu');
const SENTINEL_ID = idOf('title');

export function newsText(key: NewsTextKey, values?: Record<string, string | number>): string {
	return i18n._(idOf(key), values);
}

function install(): void {
	const locale = i18n.locale;
	if (!locale || Object.hasOwn(i18n.messages, SENTINEL_ID)) return;
	i18n.load(locale, locale === 'hu' || locale.startsWith('hu-') ? HU_MESSAGES : EN_MESSAGES);
}

i18n.on('change', install);
install();
