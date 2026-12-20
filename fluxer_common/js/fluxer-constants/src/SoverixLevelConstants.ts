// SPDX-License-Identifier: AGPL-3.0-or-later

/*
 * Soverix Global LevelUP: one global XP total and level per user, over every server.
 * Shared by the API, the web client and (by value) the admin panel. There is no XP multiplier anywhere,
 * on purpose: not for Plutonium, staff, subscriptions or events.
 */

/** off: nothing is counted. shadow: XP is counted, but users see nothing. on: everything is live. */
export const SOVERIX_LEVEL_MODES = ['off', 'shadow', 'on'] as const;
export type SoverixLevelMode = (typeof SOVERIX_LEVEL_MODES)[number];

export function isSoverixLevelMode(value: unknown): value is SoverixLevelMode {
	return typeof value === 'string' && (SOVERIX_LEVEL_MODES as ReadonlyArray<string>).includes(value);
}

/** Every tunable number of the XP engine. Staff can override them in the admin panel, inside the bounds below. */
export interface SoverixLevelTuning {
	/** XP for one counted message: a random whole number from min to max. */
	msg_xp_min: number;
	msg_xp_max: number;
	/** Seconds after a counted message before the next one counts, over every server together. */
	msg_cooldown_s: number;
	/** Message XP per UTC day. */
	msg_daily_cap: number;
	/** Voice XP for each eligible minute. */
	voice_xp_per_min: number;
	/** Voice XP per UTC day. */
	voice_daily_cap: number;
	min_account_age_days: number;
	min_guild_age_days: number;
	/** Members of the guild who are not bots. */
	min_guild_humans: number;
	/** A message counts with this many characters, or this many words, after emojis, mentions and links. */
	min_content_chars: number;
	min_content_words: number;
	/** A message equal to one of the last this many counted or refused messages of the user gets no XP. */
	repeat_window: number;
	/** Someone else eligible must have written in the channel in the last this many minutes. */
	conversation_window_min: number;
	/** XP from level L to L + 1: a·L² + b·L + c. */
	curve_a: number;
	curve_b: number;
	curve_c: number;
}

export const SOVERIX_LEVEL_DEFAULT_TUNING: Readonly<SoverixLevelTuning> = Object.freeze({
	msg_xp_min: 10,
	msg_xp_max: 15,
	msg_cooldown_s: 60,
	msg_daily_cap: 1000,
	voice_xp_per_min: 3,
	voice_daily_cap: 360,
	min_account_age_days: 7,
	min_guild_age_days: 7,
	min_guild_humans: 3,
	min_content_chars: 10,
	min_content_words: 3,
	repeat_window: 5,
	conversation_window_min: 15,
	curve_a: 5,
	curve_b: 50,
	curve_c: 100,
});

/** Inclusive bounds of each tunable value. */
export const SOVERIX_LEVEL_TUNING_BOUNDS: Readonly<Record<keyof SoverixLevelTuning, readonly [number, number]>> =
	Object.freeze({
		msg_xp_min: [1, 100],
		msg_xp_max: [1, 100],
		msg_cooldown_s: [10, 3600],
		msg_daily_cap: [0, 100_000],
		voice_xp_per_min: [0, 100],
		voice_daily_cap: [0, 100_000],
		min_account_age_days: [0, 365],
		min_guild_age_days: [0, 365],
		min_guild_humans: [2, 50],
		min_content_chars: [0, 200],
		min_content_words: [0, 50],
		repeat_window: [1, 20],
		conversation_window_min: [1, 120],
		curve_a: [0, 1000],
		curve_b: [0, 10_000],
		curve_c: [1, 100_000],
	});

export const SOVERIX_LEVEL_TUNING_KEYS = Object.keys(SOVERIX_LEVEL_DEFAULT_TUNING) as Array<keyof SoverixLevelTuning>;

/** Checks a full tuning: whole numbers, inside the bounds, and min ≤ max. Returns the first bad key, or null. */
export function findInvalidSoverixLevelTuning(tuning: SoverixLevelTuning): keyof SoverixLevelTuning | null {
	for (const key of SOVERIX_LEVEL_TUNING_KEYS) {
		const value = tuning[key];
		const [min, max] = SOVERIX_LEVEL_TUNING_BOUNDS[key];
		if (!Number.isInteger(value) || value < min || value > max) return key;
	}
	if (tuning.msg_xp_min > tuning.msg_xp_max) return 'msg_xp_max';
	return null;
}

/** XP needed to go from `level` to `level + 1`. */
export function soverixXpForNextLevel(
	level: number,
	tuning: Pick<SoverixLevelTuning, 'curve_a' | 'curve_b' | 'curve_c'>,
) {
	return tuning.curve_a * level * level + tuning.curve_b * level + tuning.curve_c;
}

export interface SoverixLevelProgress {
	level: number;
	/** Total XP where the current level started. */
	level_start_xp: number;
	/** Total XP where the next level starts. */
	next_level_xp: number;
}

const MAX_LEVEL = 100_000;

/** The level of a total, with the bounds of that level. */
export function soverixLevelProgress(
	totalXp: number,
	tuning: Pick<SoverixLevelTuning, 'curve_a' | 'curve_b' | 'curve_c'>,
): SoverixLevelProgress {
	let level = 0;
	let start = 0;
	let next = soverixXpForNextLevel(0, tuning);
	while (totalXp >= next && level < MAX_LEVEL) {
		level += 1;
		start = next;
		next = start + soverixXpForNextLevel(level, tuning);
	}
	return {level, level_start_xp: start, next_level_xp: next};
}

export const SOVERIX_LEVEL_LEADERBOARD_SIZE = 1000;
export const SOVERIX_LEVEL_LEADERBOARD_PAGE_SIZE = 50;

/** Prepared for later, no UI yet. Only these preset ids can be stored; there is never an own image. */
export const SOVERIX_LEVEL_BAR_COLORS = ['default'] as const;
export const SOVERIX_LEVEL_CARD_STYLES = ['default'] as const;

/** The app link of a rank card. The client draws a live card for it; older clients show a plain link. */
export const SOVERIX_RANK_LINK_PREFIX = 'soverix://rank/';

/** Gateway event to the user only, when their level goes up (mode on, notification on). */
export const SOVERIX_LEVEL_UP_EVENT = 'SOVERIX_LEVEL_UP';

export const SoverixLevelErrorCodes = {
	FEATURE_DISABLED: 'SOVERIX_LEVELS_DISABLED',
	/** Same answer for a hidden, excluded or unknown user, so it does not tell which one it is. */
	NOT_PUBLIC: 'SOVERIX_LEVEL_NOT_PUBLIC',
	STORE_UNAVAILABLE: 'SOVERIX_LEVELS_STORE_UNAVAILABLE',
	INVALID_TUNING: 'SOVERIX_LEVELS_INVALID_TUNING',
} as const;
