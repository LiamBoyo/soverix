// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {defineTable} from '@app/api/database/CassandraTableDsl';

/* Soverix tables live here and not in Tables.ts, see SoverixGuildTagTables. */

export interface SoverixTypingStyleRow {
	user_id: UserID;
	/** JSON text of SoverixTypingStyle, or null for the default indicator. */
	style: string | null;
	/** Whether this user sees the custom typing indicators of others. */
	show_others: boolean;
	updated_at: Date;
}

export const SoverixTypingStyles = defineTable<SoverixTypingStyleRow, 'user_id'>({
	name: 'soverix_typing_styles',
	columns: ['user_id', 'style', 'show_others', 'updated_at'],
	primaryKey: ['user_id'],
});

export interface SoverixTypingStyleConfigRow {
	key: string;
	value: string;
}

export const SoverixTypingStyleConfig = defineTable<SoverixTypingStyleConfigRow, 'key'>({
	name: 'soverix_typing_style_config',
	columns: ['key', 'value'],
	primaryKey: ['key'],
});
