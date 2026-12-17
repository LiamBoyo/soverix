// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {defineTable} from '@app/api/database/CassandraTableDsl';

/*
 * Soverix tables live here and not in Tables.ts, to keep upstream merges clean. On Postgres every table is
 * a `table_name` value of the generic kv table, so no DDL is needed.
 */

export interface SoverixGuildTagRow {
	guild_id: GuildID;
	tag: string;
	badge: string;
	color: number;
	enabled: boolean;
	/** Last change by the guild after the first setup. Starts the cooldown. */
	changed_at: Date | null;
	updated_at: Date;
	updated_by: UserID | null;
	staff_disabled_at: Date | null;
	staff_disabled_by: UserID | null;
	staff_disabled_reason: string | null;
	/** Reserved tag given by staff. The guild may keep using it, and no other guild can get it meanwhile. */
	staff_granted_tag: string | null;
}

export const SoverixGuildTags = defineTable<SoverixGuildTagRow, 'guild_id'>({
	name: 'soverix_guild_tags',
	columns: [
		'guild_id',
		'tag',
		'badge',
		'color',
		'enabled',
		'changed_at',
		'updated_at',
		'updated_by',
		'staff_disabled_at',
		'staff_disabled_by',
		'staff_disabled_reason',
		'staff_granted_tag',
	],
	primaryKey: ['guild_id'],
});

export interface SoverixGuildTagSelectionRow {
	user_id: UserID;
	guild_id: GuildID;
	selected_at: Date;
}

/** The guild whose tag a user picked. Survives a disabled tag, so the tag comes back when it is enabled again. */
export const SoverixGuildTagSelections = defineTable<SoverixGuildTagSelectionRow, 'user_id'>({
	name: 'soverix_guild_tag_selections',
	columns: ['user_id', 'guild_id', 'selected_at'],
	primaryKey: ['user_id'],
});

export interface SoverixGuildTagWearerRow {
	guild_id: GuildID;
	user_id: UserID;
}

/** Index of the selections by guild. A stale row is harmless: the selection row decides. */
export const SoverixGuildTagWearers = defineTable<SoverixGuildTagWearerRow, 'guild_id' | 'user_id', 'guild_id'>({
	name: 'soverix_guild_tag_wearers',
	columns: ['guild_id', 'user_id'],
	primaryKey: ['guild_id', 'user_id'],
	partitionKey: ['guild_id'],
});

export interface SoverixGuildTagBlocklistRow {
	phrase: string;
	mode: string;
}

export const SoverixGuildTagBlocklist = defineTable<SoverixGuildTagBlocklistRow, 'phrase'>({
	name: 'soverix_guild_tag_blocklist',
	columns: ['phrase', 'mode'],
	primaryKey: ['phrase'],
});

export interface SoverixGuildTagConfigRow {
	key: string;
	value: string;
}

export const SoverixGuildTagConfig = defineTable<SoverixGuildTagConfigRow, 'key'>({
	name: 'soverix_guild_tag_config',
	columns: ['key', 'value'],
	primaryKey: ['key'],
});

export interface SoverixGuildTagIconCategoryRow {
	category_id: bigint;
	name: string;
	position: number;
}

export const SoverixGuildTagIconCategories = defineTable<SoverixGuildTagIconCategoryRow, 'category_id'>({
	name: 'soverix_guild_tag_icon_categories',
	columns: ['category_id', 'name', 'position'],
	primaryKey: ['category_id'],
});

export interface SoverixGuildTagIconRow {
	icon_id: bigint;
	category_id: bigint;
	name: string;
	/** JSON text: Array<{id, name, hash}>. The first one is the default. */
	variants: string;
}

export const SoverixGuildTagIcons = defineTable<SoverixGuildTagIconRow, 'icon_id'>({
	name: 'soverix_guild_tag_icons',
	columns: ['icon_id', 'category_id', 'name', 'variants'],
	primaryKey: ['icon_id'],
});
