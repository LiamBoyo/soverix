// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {deleteOneOrMany, fetchMany, fetchOne, upsertOne} from '@app/api/database/CassandraQueryExecution';
import {defineTable} from '@app/api/database/CassandraTableDsl';
import {
	SoverixAutomationConfig,
	type SoverixAutomationConfigRow,
} from '@app/api/soverix_automation/SoverixAutomationTables';
import {SOVERIX_PROTECTION_BOUNDS as BOUNDS} from '@fluxer/constants/src/SoverixProtectionConstants';
import {SOVERIX_WORD_FILTER_TIMEOUT_DEFAULT_MINUTES} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {SoverixProtectionSettings} from '@fluxer/schema/src/domains/guild/SoverixProtectionSchemas';

/* A table of its own, for the reason given at SoverixWordFilterRow. */
export interface SoverixProtectionRow {
	guild_id: GuildID;
	enabled: boolean;
	/** SoverixProtectionSettings without `enabled`, as JSON. A missing field has its default. */
	settings: string;
	updated_by: UserID | null;
	updated_at: Date;
}

const Protections = defineTable<SoverixProtectionRow, 'guild_id'>({
	name: 'soverix_automation_protections',
	columns: ['guild_id', 'enabled', 'settings', 'updated_by', 'updated_at'],
	primaryKey: ['guild_id'],
});

const FETCH = Protections.select({where: Protections.where.eq('guild_id'), limit: 1});
const LIST = Protections.select();
const FETCH_CONFIG = SoverixAutomationConfig.select({where: SoverixAutomationConfig.where.eq('key'), limit: 1});
const SWITCH_KEY = 'protection_enabled';

const DEFAULTS: Omit<SoverixProtectionSettings, 'enabled'> = {
	log_channel_id: null,
	timeout_minutes: SOVERIX_WORD_FILTER_TIMEOUT_DEFAULT_MINUTES,
	exempt_moderators: true,
	exempt_role_ids: [],
	exempt_channel_ids: [],
	flood: {
		enabled: true,
		action: 'block',
		messages: BOUNDS.flood_messages.default,
		seconds: BOUNDS.flood_seconds.default,
	},
	repeat: {
		enabled: true,
		action: 'block',
		count: BOUNDS.repeat_count.default,
		seconds: BOUNDS.repeat_seconds.default,
		min_length: BOUNDS.repeat_min_length.default,
	},
	mentions: {enabled: true, action: 'block', max: BOUNDS.mentions_max.default},
	// The links of a community differ too much for a default that stops them.
	invites: {enabled: false, action: 'block'},
	pages: {enabled: false, action: 'block', mode: 'blocklist'},
	blocked: [],
	allowed: [],
	partners: [],
};

export function soverixProtectionSettings(row: SoverixProtectionRow | null): SoverixProtectionSettings {
	const stored: Partial<typeof DEFAULTS> = row ? JSON.parse(row.settings) : {};
	return {
		...DEFAULTS,
		...stored,
		flood: {...DEFAULTS.flood, ...stored.flood},
		repeat: {...DEFAULTS.repeat, ...stored.repeat},
		mentions: {...DEFAULTS.mentions, ...stored.mentions},
		invites: {...DEFAULTS.invites, ...stored.invites},
		pages: {...DEFAULTS.pages, ...stored.pages},
		enabled: row?.enabled ?? false,
	};
}

class SoverixProtectionRepository {
	async get(guildId: GuildID): Promise<SoverixProtectionRow | null> {
		return await fetchOne<SoverixProtectionRow>(FETCH.bind({guild_id: guildId}));
	}

	async listEnabled(): Promise<Array<SoverixProtectionRow>> {
		return (await fetchMany<SoverixProtectionRow>(LIST.bind({}))).filter((row) => row.enabled);
	}

	async save(guildId: GuildID, userId: UserID, {enabled, ...settings}: SoverixProtectionSettings): Promise<void> {
		await upsertOne(
			Protections.upsertAll({
				guild_id: guildId,
				enabled,
				settings: JSON.stringify(settings),
				updated_by: userId,
				updated_at: new Date(),
			}),
		);
	}

	async delete(guildId: GuildID): Promise<void> {
		await deleteOneOrMany(Protections.deleteByPk({guild_id: guildId}));
	}

	/** The switch of the message protection alone. The automation switch has to be on too. */
	async isSwitchedOn(): Promise<boolean> {
		return (await fetchOne<SoverixAutomationConfigRow>(FETCH_CONFIG.bind({key: SWITCH_KEY})))?.value === 'true';
	}

	async setSwitchedOn(on: boolean): Promise<void> {
		await upsertOne(SoverixAutomationConfig.upsertAll({key: SWITCH_KEY, value: String(on)}));
	}
}

export const soverixProtectionRepository = new SoverixProtectionRepository();
