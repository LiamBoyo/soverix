// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import {
	soverixOnboardingRepository as onboarding,
	type SoverixOnboardingGuildRow,
} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';
import {hasSoverixOnboarding, hasSoverixRules} from '@app/api/soverix_onboarding/SoverixOnboardingSections';
import {RefreshedCache} from '@app/api/utils/RefreshedCache';
import {ms} from 'itty-time';

const REFRESH_CHANNEL = 'soverix:onboarding:refresh';

export interface ActiveSoverixOnboarding {
	row: SoverixOnboardingGuildRow;
	/** null: nobody has to accept anything. */
	rulesSince: Date | null;
}

/**
 * The communities with an onboarding, in memory: every request about a channel asks for it, and most communities have
 * none. A save tells every API process, and the periodic refresh covers a lost notification.
 */
class SoverixOnboardingCache extends RefreshedCache {
	private guilds = new Map<GuildID, ActiveSoverixOnboarding>();

	constructor() {
		super({name: 'Soverix onboarding cache', channels: [REFRESH_CHANNEL], periodicIntervalMs: () => ms('1 minute')});
	}

	protected async load(): Promise<void> {
		const rows = (await onboarding.isEnabled()) ? await onboarding.listEnabledGuilds() : [];
		this.guilds = new Map(
			rows
				.filter(hasSoverixOnboarding)
				.map((row) => [row.guild_id, {row, rulesSince: hasSoverixRules(row) ? row.rules_since : null}]),
		);
	}

	get(guildId: GuildID): ActiveSoverixOnboarding | null {
		return this.guilds.get(guildId) ?? null;
	}

	/** After every change. This process is up to date when it returns, the others a moment later. */
	async changed(): Promise<void> {
		await this.refresh();
		try {
			const {getKVClient} = await import('@app/api/middleware/ServiceRegistry');
			await getKVClient().publish(REFRESH_CHANNEL, 'refresh');
		} catch (error) {
			Logger.warn({error}, 'Could not announce an onboarding change, the other processes see it within a minute');
		}
	}
}

export const soverixOnboardingCache = new SoverixOnboardingCache();
