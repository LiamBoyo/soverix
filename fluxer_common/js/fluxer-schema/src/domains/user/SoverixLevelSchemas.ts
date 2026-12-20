// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SOVERIX_LEVEL_MODES,
	SOVERIX_LEVEL_TUNING_BOUNDS,
	type SoverixLevelMode,
	type SoverixLevelTuning,
} from '@fluxer/constants/src/SoverixLevelConstants';
import type {UserPartialResponse} from '@fluxer/schema/src/domains/user/UserResponseSchemas';
import {z} from 'zod';

/* Soverix Global LevelUP. Only signed-in users reach these endpoints; there is no OpenAPI metadata on purpose. */

export interface SoverixLevelSettings {
	/** Level on the own profile. Off still collects XP. */
	show_on_profile: boolean;
	/** On the public leaderboard, and the rank card can be seen by others. */
	show_on_leaderboard: boolean;
	/** In-app toast to the user only. Nothing is ever posted to a channel. */
	levelup_notify: boolean;
}

export interface SoverixLevelProgressResponse {
	total_xp: number;
	level: number;
	level_start_xp: number;
	next_level_xp: number;
}

/** GET /users/@me/soverix-level */
export interface SoverixOwnLevelResponse extends SoverixLevelProgressResponse {
	settings: SoverixLevelSettings;
	/** Place among the users on the leaderboard, null without XP or when hidden. */
	rank: number | null;
	/** Where a hidden user would be. Only the user themself gets this. */
	would_be_rank: number | null;
	/** Staff took this user out of LevelUP: no XP, not on the leaderboard. */
	excluded: boolean;
}

/** A rank card: own (/rank) or of someone on the leaderboard (/rank <user>, soverix://rank/<id>). */
export interface SoverixRankCardResponse extends SoverixLevelProgressResponse {
	user: UserPartialResponse;
	rank: number | null;
	/** Only on the own card: the user is hidden, so `rank` is where they would be. */
	hidden?: boolean;
}

export interface SoverixLeaderboardEntry {
	rank: number;
	user: UserPartialResponse;
	level: number;
	total_xp: number;
}

export interface SoverixLeaderboardResponse {
	entries: Array<SoverixLeaderboardEntry>;
	page: number;
	page_count: number;
	page_size: number;
}

export const SoverixLevelSettingsUpdateRequest = z
	.object({
		show_on_profile: z.boolean().optional(),
		show_on_leaderboard: z.boolean().optional(),
		levelup_notify: z.boolean().optional(),
	})
	.strict();
export type SoverixLevelSettingsUpdateRequest = z.infer<typeof SoverixLevelSettingsUpdateRequest>;

/** Data of the SOVERIX_LEVEL_UP gateway event. */
export interface SoverixLevelUpEvent extends SoverixLevelProgressResponse {
	previous_level: number;
}

// Admin

const tuningShape = Object.fromEntries(
	Object.entries(SOVERIX_LEVEL_TUNING_BOUNDS).map(([key, [min, max]]) => [key, z.number().int().min(min).max(max)]),
) as {[K in keyof SoverixLevelTuning]: z.ZodNumber};

export const SoverixLevelTuningRequest = z.object(tuningShape).strict();

export const SoverixLevelModeRequest = z.object({mode: z.enum(SOVERIX_LEVEL_MODES)}).strict();

const Reason = z.string().trim().min(1).max(500);

/** Either `delta` (may be negative) or `reset`. The total never goes below zero. */
export const SoverixLevelAdjustRequest = z
	.object({
		delta: z.number().int().min(-10_000_000).max(10_000_000).optional(),
		reset: z.boolean().optional(),
		reason: Reason,
	})
	.strict()
	.refine((value) => (value.reset === true) !== (value.delta !== undefined && value.delta !== 0), {
		message: 'Give either a non-zero delta or reset: true',
	});
export type SoverixLevelAdjustRequest = z.infer<typeof SoverixLevelAdjustRequest>;

export const SoverixLevelExclusionRequest = z.object({excluded: z.boolean(), reason: Reason}).strict();
export type SoverixLevelExclusionRequest = z.infer<typeof SoverixLevelExclusionRequest>;

export interface SoverixLevelAdminStats {
	users_with_xp: number;
	/** Users per level bucket (bucket = the first level of a range of 5). */
	level_histogram: Array<{level: number; users: number}>;
	active_24h: number;
	xp_24h_p50: number;
	xp_24h_p90: number;
	xp_24h_p99: number;
	msg_cap_hits_24h: number;
	voice_cap_hits_24h: number;
}

export interface SoverixLevelAdminStateResponse {
	mode: SoverixLevelMode;
	tuning: SoverixLevelTuning;
	defaults: SoverixLevelTuning;
	/** False when the instance runs its KV on Postgres: then LevelUP cannot be turned on. */
	store_available: boolean;
	stats: SoverixLevelAdminStats | null;
}
