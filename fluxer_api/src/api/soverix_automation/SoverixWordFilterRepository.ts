// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {deleteOneOrMany, fetchMany, fetchOne, upsertOne} from '@app/api/database/CassandraQueryExecution';
import {defineTable} from '@app/api/database/CassandraTableDsl';
import {
	SoverixAutomationConfig,
	type SoverixAutomationConfigRow,
} from '@app/api/soverix_automation/SoverixAutomationTables';
import type {SoverixWordFilterSettings} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';

/*
 * A table of its own: an older API writes whole rows of soverix_automation_guilds, and would drop new columns after
 * a rollback.
 */
export interface SoverixWordFilterRow {
	guild_id: GuildID;
	enabled: boolean;
	/** SoverixWordFilterSettings without `enabled`, as JSON. A missing field has its default. */
	settings: string;
	updated_by: UserID | null;
	updated_at: Date;
}

const WordFilters = defineTable<SoverixWordFilterRow, 'guild_id'>({
	name: 'soverix_automation_word_filters',
	columns: ['guild_id', 'enabled', 'settings', 'updated_by', 'updated_at'],
	primaryKey: ['guild_id'],
});

const FETCH = WordFilters.select({where: WordFilters.where.eq('guild_id'), limit: 1});
const LIST = WordFilters.select();
const FETCH_CONFIG = SoverixAutomationConfig.select({where: SoverixAutomationConfig.where.eq('key'), limit: 1});
const SWITCH_KEY = 'word_filter_enabled';

const DEFAULTS: Omit<SoverixWordFilterSettings, 'enabled'> = {
	log_channel_id: null,
	action: 'block',
	accents: true,
	exempt_moderators: true,
	exempt_role_ids: [],
	exempt_channel_ids: [],
	entries: [],
	allowed: [],
};

export function soverixWordFilterSettings(row: SoverixWordFilterRow | null): SoverixWordFilterSettings {
	return {...DEFAULTS, ...(row ? JSON.parse(row.settings) : {}), enabled: row?.enabled ?? false};
}

export class SoverixWordFilterRepository {
	async get(guildId: GuildID): Promise<SoverixWordFilterRow | null> {
		return await fetchOne<SoverixWordFilterRow>(FETCH.bind({guild_id: guildId}));
	}

	async listEnabled(): Promise<Array<SoverixWordFilterRow>> {
		return (await fetchMany<SoverixWordFilterRow>(LIST.bind({}))).filter((row) => row.enabled);
	}

	async save(guildId: GuildID, userId: UserID, {enabled, ...settings}: SoverixWordFilterSettings): Promise<void> {
		await upsertOne(
			WordFilters.upsertAll({
				guild_id: guildId,
				enabled,
				settings: JSON.stringify(settings),
				updated_by: userId,
				updated_at: new Date(),
			}),
		);
	}

	async delete(guildId: GuildID): Promise<void> {
		await deleteOneOrMany(WordFilters.deleteByPk({guild_id: guildId}));
	}

	/** The switch of the word filter alone. The automation switch has to be on too. */
	async isSwitchedOn(): Promise<boolean> {
		return (await fetchOne<SoverixAutomationConfigRow>(FETCH_CONFIG.bind({key: SWITCH_KEY})))?.value === 'true';
	}

	async setSwitchedOn(on: boolean): Promise<void> {
		await upsertOne(SoverixAutomationConfig.upsertAll({key: SWITCH_KEY, value: String(on)}));
	}
}

export const soverixWordFilterRepository = new SoverixWordFilterRepository();
