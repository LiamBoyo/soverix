// SPDX-License-Identifier: AGPL-3.0-or-later

/** The "What's New" window. Shared by the API and the web client; the admin panel keeps its own copy of the lists. */

/** Never remove or rename a key: stored entries refer to it. The clients translate each one. */
export const SOVERIX_NEWS_SECTION_TYPES = ['new', 'improved', 'fixed', 'important', 'custom'] as const;
export type SoverixNewsSectionType = (typeof SOVERIX_NEWS_SECTION_TYPES)[number];

/** Never remove or rename a key. Every color is readable (4.5:1) as text on the windows of its theme. */
export const SOVERIX_NEWS_COLORS = {
	violet: {light: '#6d28d9', dark: '#c4b5fd'},
	blue: {light: '#1d4ed8', dark: '#93c5fd'},
	teal: {light: '#115e59', dark: '#5eead4'},
	green: {light: '#166534', dark: '#86efac'},
	amber: {light: '#854d0e', dark: '#fcd34d'},
	orange: {light: '#9a3412', dark: '#fdba74'},
	rose: {light: '#be123c', dark: '#fda4af'},
	slate: {light: '#475569', dark: '#cbd5e1'},
} as const;
export type SoverixNewsColor = keyof typeof SOVERIX_NEWS_COLORS;
export const SOVERIX_NEWS_COLOR_KEYS = Object.keys(SOVERIX_NEWS_COLORS) as [
	SoverixNewsColor,
	...Array<SoverixNewsColor>,
];

const TYPE_COLORS: Readonly<Record<SoverixNewsSectionType, SoverixNewsColor>> = {
	new: 'green',
	improved: 'blue',
	fixed: 'amber',
	important: 'rose',
	custom: 'violet',
};

/** Only a custom section has a color of its own. */
export function soverixNewsColorOf(section: {type: SoverixNewsSectionType; color: SoverixNewsColor | null}) {
	return (section.type === 'custom' && section.color) || TYPE_COLORS[section.type];
}

export const SOVERIX_NEWS_ENTRIES_MAX = 200;
export const SOVERIX_NEWS_SECTIONS_MAX = 12;
export const SOVERIX_NEWS_TITLE_MAX = 120;
export const SOVERIX_NEWS_SECTION_TITLE_MAX = 60;
export const SOVERIX_NEWS_INTRO_MAX = 1000;
export const SOVERIX_NEWS_BODY_MAX = 4000;
export const SOVERIX_NEWS_ALT_MAX = 300;
export const SOVERIX_NEWS_HISTORY_PAGE = 10;
export const SOVERIX_NEWS_POPUP_GAP_DAYS_DEFAULT = 3;
export const SOVERIX_NEWS_POPUP_GAP_DAYS_MAX = 30;

/** The media proxy also shrinks animated images, but they have to fit into a request of the admin panel. */
export const SOVERIX_NEWS_COVER_MAX_BYTES = 8 * 1024 * 1024;
export const SOVERIX_NEWS_COVER_MIN_WIDTH = 640;
export const SOVERIX_NEWS_COVER_FORMATS: ReadonlyArray<string> = ['png', 'apng', 'jpeg', 'webp', 'gif', 'avif'];

/** Goes to all sessions of the user, so the dot disappears on every device. */
export const SOVERIX_NEWS_STATE_EVENT = 'SOVERIX_NEWS_STATE';

export const SoverixNewsErrorCodes = {
	FEATURE_DISABLED: 'SOVERIX_NEWS_DISABLED',
	STAFF_ONLY: 'SOVERIX_NEWS_STAFF_ONLY',
	UNKNOWN_ENTRY: 'SOVERIX_NEWS_UNKNOWN_ENTRY',
	TOO_MANY_ENTRIES: 'SOVERIX_NEWS_TOO_MANY_ENTRIES',
	NO_SECTIONS: 'SOVERIX_NEWS_NO_SECTIONS',
	COVER_UNUSABLE: 'SOVERIX_NEWS_COVER_UNUSABLE',
	BUSY: 'SOVERIX_NEWS_BUSY',
} as const;

const WEB_VERSION = /^(\d{8})\.(\d{1,4})$/u;
const DESKTOP_VERSION = /^(\d{4})\.(\d{3,4})\.(\d{1,4})$/u;

/** Date (YYYYMMDD) and number of a release. */
export type SoverixVersion = readonly [date: number, release: number];

/**
 * The web client carries the release tag (20261229.3). The desktop modules have the same tag as a version, without the
 * leading zero of the month (2026.1229.3, 2027.105.1). null: not a release, e.g. "dev".
 */
export function parseSoverixVersion(text: string | null | undefined): SoverixVersion | null {
	const web = WEB_VERSION.exec(text ?? '');
	if (web) return [Number(web[1]), Number(web[2])];
	const desktop = DESKTOP_VERSION.exec(text ?? '');
	if (desktop) return [Number(`${desktop[1]}${desktop[2]!.padStart(4, '0')}`), Number(desktop[3])];
	return null;
}

export const formatSoverixTag = ([date, release]: SoverixVersion): string => `${date}.${release}`;

/** Whether a client is at least at `minimum`. Compared as numbers: as text, .10 would come before .9. */
export function hasSoverixVersion(client: string | null | undefined, minimum: string | null): boolean {
	if (minimum === null) return true;
	const [have, need] = [parseSoverixVersion(client), parseSoverixVersion(minimum)];
	if (!have || !need) return false;
	return have[0] === need[0] ? have[1] >= need[1] : have[0] > need[0];
}
