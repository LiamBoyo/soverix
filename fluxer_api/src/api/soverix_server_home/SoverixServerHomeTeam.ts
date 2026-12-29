// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {withGuildUpdateLock} from '@app/api/guild/GuildUpdateLock';
import {getCacheService, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {mapSoverixHomeTeam, readSoverixHomeTeam} from '@app/api/soverix_server_home/SoverixServerHomeBlocks';
import {homeNotAvailableError} from '@app/api/soverix_server_home/SoverixServerHomeErrors';
import {
	soverixServerHomeRepository as homes,
	type SoverixHomeRow,
} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import type {SoverixHomePrivacyResponse} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';

/* How somebody gets out of the team of a community. Hooks import this file, keep the imports light. */

const isInTeam = (row: SoverixHomeRow | null, userId: UserID): row is SoverixHomeRow =>
	readSoverixHomeTeam(row).some((member) => member.user_id === userId.toString());

const without = (row: SoverixHomeRow, userId: UserID): SoverixHomeRow =>
	mapSoverixHomeTeam(row, (member) => (member.user_id === userId.toString() ? {...member, user_id: null} : member));

/** The member left the community. The entry forgets who it was, so coming back does not bring the title back. */
export async function detachSoverixHomeTeamMember(guildId: GuildID, userId: UserID): Promise<void> {
	if (!isInTeam(await homes.get(guildId), userId)) return;
	await withGuildUpdateLock(getCacheService(), guildId, async () => {
		const row = await homes.get(guildId);
		if (isInTeam(row, userId)) await homes.upsert(without(row, userId));
	});
}

/** The user does not want to be in the team of this community. Nobody is told, and there is no audit log entry. */
export async function leaveSoverixHomeTeam(guildId: GuildID, userId: UserID): Promise<void> {
	await withGuildUpdateLock(getCacheService(), guildId, async () => {
		const row = await homes.get(guildId);
		const guild = await getGuildRepository().findUnique(guildId);
		if (!guild || !isInTeam(row, userId)) throw homeNotAvailableError();
		await homes.addLeftTeam({user_id: userId, guild_id: guildId, guild_name: guild.name, left_at: new Date()});
		await homes.upsert(without(row, userId));
	});
}

/** Somebody who is no member any more sees the name that the community had back then. */
export async function listSoverixHomeLeftTeams(userId: UserID): Promise<SoverixHomePrivacyResponse['left_teams']> {
	const rows = await homes.listLeftTeams(userId);
	const named = await Promise.all(
		rows.map(async ({guild_id: guildId, guild_name: name}) => {
			const [guild, member] = await Promise.all([
				getGuildRepository().findUnique(guildId),
				getGuildRepository().getMember(guildId, userId),
			]);
			if (guild) return [{guild_id: guildId.toString(), name: member ? guild.name : name}];
			await homes.deleteLeftTeam(userId, guildId);
			return [];
		}),
	);
	return named.flat();
}
