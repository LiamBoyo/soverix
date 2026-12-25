// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ChannelID, GuildID, UserID} from '@app/api/BrandedTypes';
import {defineTable} from '@app/api/database/CassandraTableDsl';

/* Soverix tables live here and not in Tables.ts, see SoverixGuildTagTables. */

export interface SoverixAutomationGuildRow {
	guild_id: GuildID;
	welcome_enabled: boolean;
	welcome_channel_id: ChannelID | null;
	welcome_text: string | null;
	goodbye_enabled: boolean;
	goodbye_channel_id: ChannelID | null;
	goodbye_text: string | null;
	updated_by: UserID | null;
	updated_at: Date;
}

export const SoverixAutomationGuilds = defineTable<SoverixAutomationGuildRow, 'guild_id'>({
	name: 'soverix_automation_guilds',
	columns: [
		'guild_id',
		'welcome_enabled',
		'welcome_channel_id',
		'welcome_text',
		'goodbye_enabled',
		'goodbye_channel_id',
		'goodbye_text',
		'updated_by',
		'updated_at',
	],
	primaryKey: ['guild_id'],
});

export interface SoverixAutomationQueueRow {
	guild_id: GuildID;
	/** Snowflake, so the queue is read in the order of the joins and leaves. */
	entry_id: bigint;
	/** SoverixAutomationModule. */
	kind: string;
	user_id: UserID;
	/** The membership this entry is about. A later membership of the same user has its own entry. */
	joined_at: Date;
}

export const SoverixAutomationQueue = defineTable<SoverixAutomationQueueRow, 'guild_id' | 'entry_id', 'guild_id'>({
	name: 'soverix_automation_queue',
	columns: ['guild_id', 'entry_id', 'kind', 'user_id', 'joined_at'],
	primaryKey: ['guild_id', 'entry_id'],
	partitionKey: ['guild_id'],
});

/** One row for every community with a queue. The sender goes through these. */
export interface SoverixAutomationQueueGuildRow {
	guild_id: GuildID;
	/** When the long queue was noted in the audit log. The row goes away with the last entry. */
	warned_at: Date | null;
}

export const SoverixAutomationQueueGuilds = defineTable<SoverixAutomationQueueGuildRow, 'guild_id'>({
	name: 'soverix_automation_queue_guilds',
	columns: ['guild_id', 'warned_at'],
	primaryKey: ['guild_id'],
});

export interface SoverixAutomationConfigRow {
	key: string;
	value: string;
}

export const SoverixAutomationConfig = defineTable<SoverixAutomationConfigRow, 'key'>({
	name: 'soverix_automation_config',
	columns: ['key', 'value'],
	primaryKey: ['key'],
});
