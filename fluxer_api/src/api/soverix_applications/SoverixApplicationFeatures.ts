// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import type {GuildRow} from '@app/api/database/types/GuildTypes';
import {mapGuildToGuildResponse} from '@app/api/guild/GuildModel';
import {type GuildUpdateLocks, withGuildUpdateLock} from '@app/api/guild/GuildUpdateLock';
import {enqueuePruneGuildVisits, onGuildVisitSettingsChanged} from '@app/api/guild/visits/GuildVisitLifecycle';
import {emitGuildUpdated} from '@app/api/infrastructure/events/DomainEvents';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import {getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import type {Guild} from '@app/api/models/Guild';
import {soverixApplicationRepository as applications} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {GuildFeatures} from '@fluxer/constants/src/GuildConstants';
import {SOVERIX_APPLICATIONS_FEATURE} from '@fluxer/constants/src/SoverixApplicationConstants';

/* What applications change about the community itself. */

async function writeGuild(guild: Guild, patch: Partial<GuildRow>, actorId: UserID | null): Promise<void> {
	const updated = await getGuildRepository().upsertPartial(guild.id, patch, guild.toRow());
	const data = mapGuildToGuildResponse(updated);
	await getGatewayService().dispatchGuild({guildId: guild.id, event: 'GUILD_UPDATE', data});
	await onGuildVisitSettingsChanged({guildId: guild.id, before: guild, after: updated});
	emitGuildUpdated({previous: guild, updated, actorId});
}

/**
 * The mark for the clients. Turning it on also turns the preview off, which would let everybody read without an
 * application: the owner can turn it on again on purpose. Call it under the update lock of the guild.
 */
export async function markSoverixApplicationGuild(guildId: GuildID, on: boolean, actorId: UserID): Promise<void> {
	const guild = await getGuildRepository().findUnique(guildId);
	if (!guild || guild.features.has(SOVERIX_APPLICATIONS_FEATURE) === on) return;
	const features = new Set<string>(guild.features);
	if (on) {
		features.add(SOVERIX_APPLICATIONS_FEATURE);
		features.delete(GuildFeatures.VISITS_ENABLED);
	} else {
		features.delete(SOVERIX_APPLICATIONS_FEATURE);
	}
	await writeGuild(guild, {features}, actorId);
	// Visits through an automatic invite do not need the preview, so they are there without it as well.
	if (on && !guild.features.has(GuildFeatures.VISITS_ENABLED)) await enqueuePruneGuildVisits(guildId, 'disabled');
}

/**
 * Before a rollback: an older API does not know applications and would let everybody in. It knows the pause of the
 * invites, which stops every way in except staff. Remembers where it was set, so that only that is taken back.
 */
export async function stopSoverixApplicationJoins(locks: GuildUpdateLocks, actorId: UserID): Promise<Array<string>> {
	const stopped = new Set(await applications.listStoppedGuilds());
	for (const {guild_id: guildId, enabled} of await applications.listGuilds()) {
		if (!enabled) continue;
		await withGuildUpdateLock(locks, guildId, async () => {
			const guild = await getGuildRepository().findUnique(guildId);
			const paused = guild?.features.has(GuildFeatures.INVITES_DISABLED);
			// A pause with an end would end during the rollback. It becomes one without.
			if (!guild || (paused && guild.invitesPausedUntil === null)) return;
			// First the note: a community must not stay closed with nobody knowing why.
			stopped.add(guildId.toString());
			await applications.setStoppedGuilds([...stopped]);
			const features = new Set<string>(guild.features).add(GuildFeatures.INVITES_DISABLED);
			features.delete(GuildFeatures.RAID_DETECTED);
			await writeGuild(guild, {features, invites_paused_until: null}, actorId);
		});
	}
	return [...stopped];
}

export async function resumeSoverixApplicationJoins(locks: GuildUpdateLocks, actorId: UserID): Promise<void> {
	const stopped = new Set(await applications.listStoppedGuilds());
	for (const id of [...stopped]) {
		const guildId = BigInt(id) as GuildID;
		await withGuildUpdateLock(locks, guildId, async () => {
			const guild = await getGuildRepository().findUnique(guildId);
			// Paused again since then, with an end: that is not ours any more.
			if (guild?.features.has(GuildFeatures.INVITES_DISABLED) && guild.invitesPausedUntil === null) {
				const features = new Set<string>(guild.features);
				features.delete(GuildFeatures.INVITES_DISABLED);
				await writeGuild(guild, {features}, actorId);
			}
			stopped.delete(id);
			await applications.setStoppedGuilds([...stopped]);
		});
	}
}
