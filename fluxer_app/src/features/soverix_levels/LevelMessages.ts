// SPDX-License-Identifier: AGPL-3.0-or-later

import {i18n} from '@lingui/core';

/*
 * Soverix LevelUP strings. Like the guild tags and the typing indicator, they ship their own catalog with explicit
 * ids instead of the upstream .po files, so upstream merges never touch them. Production has no runtime ICU
 * compiler, so the catalog holds plain text only; numbers are put in place by the helpers below.
 */
const T = {
	navLabel: {en: 'Leaderboard', hu: 'Ranglista'},
	pageTitle: {en: 'Global leaderboard', hu: 'Globális ranglista'},
	pageDescription: {
		en: 'Levels count over every community together. Only people who chose to appear here are listed.',
		hu: 'A szint minden közösségben együtt számít. Csak azok szerepelnek itt, akik ezt engedélyezték.',
	},
	columnRank: {en: 'Rank', hu: 'Hely'},
	columnUser: {en: 'User', hu: 'Felhasználó'},
	columnLevel: {en: 'Level', hu: 'Szint'},
	columnXp: {en: 'XP', hu: 'XP'},
	empty: {en: 'Nobody is on the leaderboard yet.', hu: 'Még senki nincs a ranglistán.'},
	previousPage: {en: 'Previous', hu: 'Előző'},
	nextPage: {en: 'Next', hu: 'Következő'},
	page: {en: 'Page', hu: 'Oldal'},
	loading: {en: 'Loading…', hu: 'Betöltés…'},
	settingsTitle: {en: 'Level', hu: 'Szint'},
	settingsDescription: {
		en: 'You earn XP by talking with others in community channels and in voice, over every community together.',
		hu: 'XP-t a közösségek csatornáiban és hangcsatornáiban, másokkal beszélgetve szerzel, minden közösségben együtt.',
	},
	showOnProfile: {en: 'Show my level on my profile', hu: 'Szint megjelenítése a profilomon'},
	showOnProfileHint: {
		en: 'When this is off, you still earn XP and level up; others just do not see your level.',
		hu: 'Kikapcsolva is gyűjtesz XP-t és lépsz szintet, csak mások nem látják a szintedet.',
	},
	showOnLeaderboard: {en: 'Appear on the public leaderboard', hu: 'Szerepelek a nyilvános ranglistán'},
	showOnLeaderboardHint: {
		en: 'Signed-in users can see your place, level and XP on the leaderboard and on your rank card. Communities may also list you on their home page among their most active members of the week. When this is off, nobody else can open your rank card either.',
		hu: 'A bejelentkezett felhasználók látják a helyezésedet, a szintedet és az XP-det a ranglistán és a rangkártyádon. A közösségek a kezdőlapjukon a hét legaktívabb tagjai között is megmutathatnak. Kikapcsolva a rangkártyádat sem nyithatja meg más.',
	},
	levelupNotify: {en: 'Tell me when I level up', hu: 'Szintlépés-értesítés'},
	levelupNotifyHint: {
		en: 'A short notice that only you see. Nothing is ever posted to a channel.',
		hu: 'Rövid értesítés, amit csak te látsz. Csatornába soha nem kerül semmi.',
	},
	rank: {en: 'Rank', hu: 'Helyezés'},
	notRanked: {en: 'No rank yet', hu: 'Még nincs helyezésed'},
	wouldBeRank: {
		en: 'You are hidden from the leaderboard. Only you see where you would be:',
		hu: 'Rejtve vagy a ranglistán. Csak te látod, hányadik lennél:',
	},
	excluded: {
		en: 'Staff took your account out of levels: you do not earn XP and are not listed.',
		hu: 'A staff kivette a fiókodat a szintrendszerből: nem gyűjtesz XP-t, és nem szerepelsz a ranglistán.',
	},
	openLeaderboard: {en: 'Open the leaderboard', hu: 'Ranglista megnyitása'},
	totalXp: {en: 'Total XP', hu: 'Összes XP'},
	notPublic: {en: "This user's level is not public.", hu: 'Ennek a felhasználónak a szintje nem nyilvános.'},
	share: {en: 'Share in this channel', hu: 'Megosztás ebben a csatornában'},
	hiddenCard: {
		en: 'You are hidden from the leaderboard, so this is where you would be.',
		hu: 'Rejtve vagy a ranglistán, ezért ez az a hely, ahol lennél.',
	},
	levelUp: {en: 'Level up! You are now', hu: 'Szintet léptél! Mostantól:'},
	commandDescription: {
		en: 'Show your rank card, or the rank card of someone on the leaderboard. Only you see it.',
		hu: 'A rangkártyád, vagy valakié a ranglistáról. Csak te látod.',
	},
	commandUserOption: {en: 'Whose rank card (optional).', hu: 'Kinek a rangkártyája (nem kötelező).'},
	errorGeneric: {en: 'Something went wrong. Try again.', hu: 'Valami hiba történt. Próbáld újra.'},
	errorDisabled: {
		en: 'Levels are turned off on this instance.',
		hu: 'A szintrendszer ki van kapcsolva ezen a példányon.',
	},
} as const;

export type LevelTextKey = keyof typeof T;

const idOf = (key: string) => `soverix.levels.${key}`;
const catalog = (language: 'en' | 'hu') =>
	Object.fromEntries(Object.entries(T).map(([key, text]) => [idOf(key), [text[language]]]));
const EN_MESSAGES = catalog('en');
const HU_MESSAGES = catalog('hu');
const SENTINEL_ID = idOf('navLabel');

const isHungarian = () => {
	const locale = i18n.locale ?? '';
	return locale === 'hu' || locale.startsWith('hu-');
};

export function levelText(key: LevelTextKey): string {
	return i18n._(idOf(key));
}

const formatNumber = (value: number) => value.toLocaleString(isHungarian() ? 'hu-HU' : 'en-US');

/** "Level 7" / "7. szint". */
export function levelLabel(level: number): string {
	return isHungarian() ? `${level}. szint` : `Level ${level}`;
}

/** "#12" */
export const rankLabel = (rank: number) => `#${formatNumber(rank)}`;

export const xpLabel = (xp: number) => `${formatNumber(xp)} XP`;

/** "40 / 155 XP": progress inside the current level. */
export const progressLabel = (current: number, needed: number) =>
	`${formatNumber(current)} / ${formatNumber(needed)} XP`;

export const pageLabel = (page: number, pageCount: number) => `${levelText('page')} ${page} / ${pageCount}`;

function install(): void {
	const locale = i18n.locale;
	if (!locale || Object.hasOwn(i18n.messages, SENTINEL_ID)) return;
	i18n.load(locale, isHungarian() ? HU_MESSAGES : EN_MESSAGES);
}

i18n.on('change', install);
install();
