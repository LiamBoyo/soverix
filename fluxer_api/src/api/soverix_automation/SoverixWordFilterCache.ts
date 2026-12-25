// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {SoverixWordFilterMatcher} from '@app/api/soverix_automation/SoverixWordFilterMatcher';
import {
	type SoverixWordFilterRow,
	soverixWordFilterSettings,
	soverixWordFilterRepository as wordFilters,
} from '@app/api/soverix_automation/SoverixWordFilterRepository';
import {RefreshedCache} from '@app/api/utils/RefreshedCache';
import type {SoverixWordFilterSettings} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {ms} from 'itty-time';

const REFRESH_CHANNEL = 'soverix:word_filter:refresh';

export interface ActiveSoverixWordFilter {
	settings: SoverixWordFilterSettings;
	matcher: SoverixWordFilterMatcher;
}

/** Settings are read and compiled when the community gets its first message. */
class LazyWordFilter {
	private compiled: ActiveSoverixWordFilter | null = null;

	constructor(readonly row: SoverixWordFilterRow) {}

	get(): ActiveSoverixWordFilter {
		if (!this.compiled) {
			const settings = soverixWordFilterSettings(this.row);
			this.compiled = {settings, matcher: new SoverixWordFilterMatcher(settings)};
		}
		return this.compiled;
	}
}

/**
 * The filters of every community that uses one, in memory: a message never waits for the database. A save tells every
 * API process, and the periodic refresh covers a lost notification.
 */
class SoverixWordFilterCache extends RefreshedCache {
	private filters = new Map<GuildID, LazyWordFilter>();

	constructor() {
		super({
			name: 'Soverix word filter cache',
			channels: [REFRESH_CHANNEL],
			periodicIntervalMs: () => ms('1 minute'),
		});
	}

	protected async load(): Promise<void> {
		const on = (await automation.isEnabled()) && (await wordFilters.isSwitchedOn());
		const filters = new Map<GuildID, LazyWordFilter>();
		for (const row of on ? await wordFilters.listEnabled() : []) {
			const known = this.filters.get(row.guild_id);
			const unchanged = known?.row.updated_at.getTime() === row.updated_at.getTime();
			filters.set(row.guild_id, known && unchanged ? known : new LazyWordFilter(row));
		}
		this.filters = filters;
	}

	get(guildId: GuildID): ActiveSoverixWordFilter | null {
		return this.filters.get(guildId)?.get() ?? null;
	}

	/** After every change. This process is up to date when it returns, the others a moment later. */
	async changed(): Promise<void> {
		await this.refresh();
		try {
			const {getKVClient} = await import('@app/api/middleware/ServiceRegistry');
			await getKVClient().publish(REFRESH_CHANNEL, 'refresh');
		} catch (error) {
			Logger.warn({error}, 'Could not announce a word filter change, the other processes see it within a minute');
		}
	}
}

export const soverixWordFilterCache = new SoverixWordFilterCache();
