// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {deleteOneOrMany, fetchMany, fetchOne, upsertOne} from '@app/api/database/CassandraQueryExecution';
import {defineTable} from '@app/api/database/CassandraTableDsl';
import {
	SoverixAutomationConfig,
	type SoverixAutomationConfigRow,
} from '@app/api/soverix_automation/SoverixAutomationTables';
import {
	SOVERIX_WORD_FILTER_DEFAULT_ESCALATION,
	SOVERIX_WORD_FILTER_TIMEOUT_DEFAULT_MINUTES,
	type SoverixWordFilterAction,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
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
	log_full_words: true,
	action: 'block',
	timeout_minutes: SOVERIX_WORD_FILTER_TIMEOUT_DEFAULT_MINUTES,
	escalation: SOVERIX_WORD_FILTER_DEFAULT_ESCALATION,
	accents: true,
	check_nicknames: false,
	check_thread_names: false,
	check_webhooks: false,
	exempt_moderators: true,
	exempt_role_ids: [],
	exempt_channel_ids: [],
	entries: [],
	allowed: [],
};

/**
 * A warning or a timeout is stored as a block with a penalty. The first version of the filter knows only block and log:
 * after a rollback it still blocks these messages, it would let an unknown action through.
 */
interface Stored {
	action: SoverixWordFilterAction | null;
	penalty?: 'warn' | 'timeout';
}

const toStored = <T extends {action: SoverixWordFilterAction | null}>(value: T): T & Stored =>
	value.action === 'warn' || value.action === 'timeout' ? {...value, action: 'block', penalty: value.action} : value;

function fromStored<T extends {action: SoverixWordFilterAction | null}>({penalty, ...value}: T & Stored) {
	return {...value, action: value.action === 'block' && penalty ? penalty : value.action};
}

export function soverixWordFilterSettings(row: SoverixWordFilterRow | null): SoverixWordFilterSettings {
	const stored = fromStored({...DEFAULTS, ...(row ? JSON.parse(row.settings) : {})}) as typeof DEFAULTS;
	const entries = stored.entries.map((entry) => ({
		...fromStored(entry),
		// Missing in what the first version saved.
		timeout_minutes: entry.timeout_minutes ?? null,
	}));
	return {...stored, entries, enabled: row?.enabled ?? false};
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
				settings: JSON.stringify(toStored({...settings, entries: settings.entries.map(toStored)})),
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
