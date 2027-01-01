// SPDX-License-Identifier: AGPL-3.0-or-later

import {i18n} from '@lingui/core';

/*
 * The AGPL asks us to offer everyone who uses Soverix the source of the version they are using. The build puts the
 * commit in (SOURCE_SHA), so the link opens exactly that version. Soverix Social lives in the same repository, in
 * soverix_social/. Without a commit (local build) the link opens the main branch.
 */
const REPOSITORY_URL = 'https://github.com/LiamBoyo/soverix';
const SOURCE_SHA = import.meta.env.SOURCE_SHA ?? '';

export const SOVERIX_SOURCE_URL = `${REPOSITORY_URL}/tree/${SOURCE_SHA || 'soverix-main'}`;

/* Own catalog with explicit ids, like the other Soverix features, instead of the upstream .po files. */
const T = {
	label: {en: 'Source code', hu: 'Forráskód'},
	details: {
		en: 'The source of this version of Soverix and Soverix Social on GitHub',
		hu: 'A Soverix és a Soverix Social e változatának forrása a GitHubon',
	},
} satisfies Record<string, {en: string; hu: string}>;

const idOf = (key: string) => `soverix.source.${key}`;

const catalog = (language: 'en' | 'hu') =>
	Object.fromEntries(Object.entries(T).map(([key, text]) => [idOf(key), [text[language]]]));
const EN_MESSAGES = catalog('en');
const HU_MESSAGES = catalog('hu');
const SENTINEL_ID = idOf('label');

export function sourceCodeText(key: keyof typeof T): string {
	return i18n._(idOf(key));
}

function install(): void {
	const locale = i18n.locale;
	if (!locale || Object.hasOwn(i18n.messages, SENTINEL_ID)) return;
	i18n.load(locale, locale === 'hu' || locale.startsWith('hu-') ? HU_MESSAGES : EN_MESSAGES);
}

i18n.on('change', install);
install();
