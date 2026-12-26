// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {SoverixLinkRules} from '@app/api/soverix_automation/SoverixProtectionLinkRules';
import {
	soverixProtectionRepository as protections,
	type SoverixProtectionRow,
	soverixProtectionSettings,
} from '@app/api/soverix_automation/SoverixProtectionRepository';
import {RefreshedCache} from '@app/api/utils/RefreshedCache';
import type {SoverixProtectionSettings} from '@fluxer/schema/src/domains/guild/SoverixProtectionSchemas';
import {ms} from 'itty-time';

const REFRESH_CHANNEL = 'soverix:protection:refresh';

export interface ActiveSoverixProtection {
	settings: SoverixProtectionSettings;
	links: SoverixLinkRules;
}

interface Entry {
	row: SoverixProtectionRow;
	/** Made for the first message of the community. */
	active: ActiveSoverixProtection | null;
}

/** Works like SoverixWordFilterCache: a message never waits for the database to learn the rules. */
class SoverixProtectionCache extends RefreshedCache {
	private entries = new Map<GuildID, Entry>();

	constructor() {
		super({
			name: 'Soverix protection cache',
			channels: [REFRESH_CHANNEL],
			periodicIntervalMs: () => ms('1 minute'),
		});
	}

	protected async load(): Promise<void> {
		const on = (await automation.isEnabled()) && (await protections.isSwitchedOn());
		const entries = new Map<GuildID, Entry>();
		for (const row of on ? await protections.listEnabled() : []) {
			const known = this.entries.get(row.guild_id);
			const unchanged = known?.row.updated_at.getTime() === row.updated_at.getTime();
			entries.set(row.guild_id, known && unchanged ? known : {row, active: null});
		}
		this.entries = entries;
	}

	get(guildId: GuildID): ActiveSoverixProtection | null {
		const entry = this.entries.get(guildId);
		if (!entry) return null;
		if (!entry.active) {
			const settings = soverixProtectionSettings(entry.row);
			entry.active = {settings, links: new SoverixLinkRules(settings)};
		}
		return entry.active;
	}

	/** After every change. This process is up to date when it returns, the others a moment later. */
	async changed(): Promise<void> {
		await this.refresh();
		try {
			const {getKVClient} = await import('@app/api/middleware/ServiceRegistry');
			await getKVClient().publish(REFRESH_CHANNEL, 'refresh');
		} catch (error) {
			Logger.warn({error}, 'Could not announce a protection change, the other processes see it within a minute');
		}
	}
}

export const soverixProtectionCache = new SoverixProtectionCache();
