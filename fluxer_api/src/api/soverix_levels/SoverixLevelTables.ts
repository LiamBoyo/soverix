// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {defineTable} from '@app/api/database/CassandraTableDsl';

/* Soverix tables live here and not in Tables.ts, see SoverixGuildTagTables. The KV rows are the source of truth;
 * the Valkey keys of SoverixLevelHotStore are rebuilt from them when needed. */

export interface SoverixLevelRow {
	user_id: UserID;
	total_xp: number;
	level: number;
	/** When the total last changed. On a tie, the earlier total ranks higher. */
	total_reached_at: Date;
	show_on_profile: boolean;
	show_on_leaderboard: boolean;
	levelup_notify: boolean;
	excluded: boolean;
	excluded_reason: string | null;
	/** Preset ids only (SOVERIX_LEVEL_BAR_COLORS / _CARD_STYLES), no UI yet. */
	bar_color: string | null;
	card_style: string | null;
	updated_at: Date;
}

export const SoverixLevels = defineTable<SoverixLevelRow, 'user_id'>({
	name: 'soverix_levels',
	columns: [
		'user_id',
		'total_xp',
		'level',
		'total_reached_at',
		'show_on_profile',
		'show_on_leaderboard',
		'levelup_notify',
		'excluded',
		'excluded_reason',
		'bar_color',
		'card_style',
		'updated_at',
	],
	primaryKey: ['user_id'],
});

export const SOVERIX_LEVEL_DAILY_TTL_SECONDS = 35 * 24 * 60 * 60;

/** XP per user and UTC day, for the admin view and the data export. Kept for 35 days. */
export interface SoverixLevelDailyRow {
	user_id: UserID;
	/** YYYYMMDD, UTC. */
	day: string;
	msg_xp: number;
	voice_xp: number;
	msg_cap_hit: boolean;
	voice_cap_hit: boolean;
}

export const SoverixLevelDaily = defineTable<SoverixLevelDailyRow, 'user_id' | 'day', 'user_id'>({
	name: 'soverix_level_daily',
	columns: ['user_id', 'day', 'msg_xp', 'voice_xp', 'msg_cap_hit', 'voice_cap_hit'],
	primaryKey: ['user_id', 'day'],
	partitionKey: ['user_id'],
	defaultTtlSeconds: SOVERIX_LEVEL_DAILY_TTL_SECONDS,
});

/** Staff changes of a total, with the reason. The admin audit log gets them too. */
export interface SoverixLevelAdjustmentRow {
	user_id: UserID;
	/** Sorts by time: 15-digit milliseconds since the Unix epoch, a 6-digit sequence and a random suffix. */
	adjustment_id: string;
	actor_id: UserID;
	kind: 'delta' | 'reset' | 'exclude' | 'include';
	delta: number;
	total_before: number;
	total_after: number;
	reason: string;
	at: Date;
}

export const SoverixLevelAdjustments = defineTable<SoverixLevelAdjustmentRow, 'user_id' | 'adjustment_id', 'user_id'>({
	name: 'soverix_level_adjustments',
	columns: ['user_id', 'adjustment_id', 'actor_id', 'kind', 'delta', 'total_before', 'total_after', 'reason', 'at'],
	primaryKey: ['user_id', 'adjustment_id'],
	partitionKey: ['user_id'],
});

/** Instance settings: `mode` and `tuning` (JSON). */
export interface SoverixLevelConfigRow {
	key: string;
	value: string;
}

export const SoverixLevelConfig = defineTable<SoverixLevelConfigRow, 'key'>({
	name: 'soverix_level_config',
	columns: ['key', 'value'],
	primaryKey: ['key'],
});

/**
 * Members of a guild who are not bots, counted exactly up to `cap` (the threshold when counted): LevelUP only
 * needs to know whether a guild reaches the threshold. Recounted when a member leaves, and when the stored count
 * is under the threshold and older than a few minutes, so a join is seen soon too.
 */
export interface SoverixLevelGuildHumansRow {
	guild_id: GuildID;
	humans: number;
	cap: number;
	counted_at: Date;
}

export const SoverixLevelGuildHumans = defineTable<SoverixLevelGuildHumansRow, 'guild_id'>({
	name: 'soverix_level_guild_humans',
	columns: ['guild_id', 'humans', 'cap', 'counted_at'],
	primaryKey: ['guild_id'],
});
