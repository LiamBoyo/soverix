// SPDX-License-Identifier: AGPL-3.0-or-later

import {randomUUID} from 'node:crypto';
import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {withGuildUpdateLock} from '@app/api/guild/GuildUpdateLock';
import {Logger} from '@app/api/Logger';
import {getWorkerService} from '@app/api/middleware/ServiceRegistry';
import {getCacheService, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {
	isSoverixHomeBlockOn,
	mapSoverixHomeTeam,
	readSoverixHomeTeam,
	type SoverixHomeStoredTeamMember,
} from '@app/api/soverix_server_home/SoverixServerHomeBlocks';
import {assertSoverixHomeTitleAllowed} from '@app/api/soverix_server_home/SoverixServerHomeContent';
import {homeTeamMemberUnavailableError} from '@app/api/soverix_server_home/SoverixServerHomeErrors';
import {canJoinSoverixHomeTeam, describeSoverixHomeTeam} from '@app/api/soverix_server_home/SoverixServerHomePeople';
import {
	soverixServerHomeRepository as homes,
	type SoverixHomeRow,
} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import type {SoverixHomeTeamNoticePayload} from '@app/api/soverix_server_home/SoverixServerHomeTeamNotice';
import type {SoverixHomeTeamMemberRequest} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';

/** The new team. An entry that somebody else removed in the meantime stays removed. */
export async function mergeSoverixHomeTeam(
	guildId: GuildID,
	actorId: UserID,
	previous: ReadonlyArray<SoverixHomeStoredTeamMember>,
	requested: ReadonlyArray<SoverixHomeTeamMemberRequest>,
): Promise<Array<SoverixHomeStoredTeamMember>> {
	const team: Array<SoverixHomeStoredTeamMember> = [];
	const taken = new Set<string>();
	for (const {entry_id, title} of requested) {
		const known = previous.find((member) => member.entry_id === entry_id);
		if (known?.user_id) taken.add(known.user_id);
		if (known && known.title !== title) await assertSoverixHomeTitleAllowed(guildId, actorId, title);
	}
	for (const {entry_id, user_id, title} of requested) {
		if (user_id === null) {
			const known = previous.find((member) => member.entry_id === entry_id);
			if (known && !team.some((member) => member.entry_id === entry_id)) team.push({...known, title});
			continue;
		}
		const id = user_id.toString();
		if (taken.has(id) || !(await canJoinSoverixHomeTeam(guildId, id))) throw homeTeamMemberUnavailableError(id);
		taken.add(id);
		await assertSoverixHomeTitleAllowed(guildId, actorId, title);
		const notified = id === actorId.toString();
		team.push({entry_id: randomUUID(), user_id: id, title, added_at: Date.now(), notified});
	}
	return team;
}

/**
 * Has the worker tell the members whom the page shows from now on. Whoever cannot be told now stays marked for the next
 * time. Call it under the update lock of the guild.
 */
export async function announceSoverixHomeTeam(row: SoverixHomeRow): Promise<void> {
	if (!isSoverixHomeBlockOn(row, 'team')) return;
	const waiting = readSoverixHomeTeam(row).filter((member) => !member.notified && member.user_id !== null);
	if (waiting.length === 0) return;
	const told = new Set<string>();
	try {
		for (const {entry_id, member} of await describeSoverixHomeTeam(row.guild_id, waiting)) {
			if (!member) continue;
			const payload: SoverixHomeTeamNoticePayload = {guild_id: row.guild_id.toString(), user_id: member.user.id};
			await getWorkerService().addJob('soverixHomeTeamNotice', {...payload});
			told.add(entry_id);
		}
	} catch (error) {
		Logger.error({error, guildId: row.guild_id.toString()}, 'Could not queue a notice about the team of a server home');
	}
	if (told.size === 0) return;
	await homes.upsert(
		mapSoverixHomeTeam(row, (member) => (told.has(member.entry_id) ? {...member, notified: true} : member)),
	);
}

/** The user allows home pages again: teams they were added to while it was turned off show them from now on. */
export async function announceSoverixHomeTeamsOf(userId: UserID): Promise<void> {
	for (const {id: guildId} of await getGuildRepository().listUserGuilds(userId)) {
		const waits = (row: SoverixHomeRow | null) =>
			readSoverixHomeTeam(row).some((member) => member.user_id === userId.toString() && !member.notified);
		if (!waits(await homes.get(guildId))) continue;
		await withGuildUpdateLock(getCacheService(), guildId, async () => {
			const row = await homes.get(guildId);
			if (row) await announceSoverixHomeTeam(row);
		});
	}
}
