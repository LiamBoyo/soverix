// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import type {GuildMember} from '@app/api/models/GuildMember';
import {getSoverixLevelHotStore} from '@app/api/soverix_levels/SoverixLevelHotStore';
import {isSoverixHomeBlockOn} from '@app/api/soverix_server_home/SoverixServerHomeBlocks';
import {removeSoverixHomeCover} from '@app/api/soverix_server_home/SoverixServerHomeCover';
import {isSoverixHomePersonShown} from '@app/api/soverix_server_home/SoverixServerHomePrivacy';
import {soverixServerHomeRepository as homes} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import {detachSoverixHomeTeamMember} from '@app/api/soverix_server_home/SoverixServerHomeTeam';

/*
 * Called from the automation and guild tag hooks, which upstream code calls. Keep the imports light. A failure never
 * breaks the join or the removal.
 */

/** Somebody joined who is no bot and was not added in bulk by staff. */
export async function onSoverixHomeMemberJoined({guildId, userId, joinedAt}: GuildMember): Promise<void> {
	try {
		if (!isSoverixHomeBlockOn(await homes.get(guildId), 'newcomers') || !(await homes.isEnabled())) return;
		if (!(await isSoverixHomePersonShown(userId))) return;
		await getSoverixLevelHotStore()?.addHomeNewcomer(guildId.toString(), userId.toString(), joinedAt.getTime());
	} catch (error) {
		Logger.warn({error, guildId: guildId.toString()}, 'Could not note a newcomer for a server home');
	}
}

/** A member left, was kicked or banned, or deleted the account. */
export async function onSoverixHomeMemberRemoved(guildId: GuildID, userId: UserID): Promise<void> {
	try {
		await getSoverixLevelHotStore()?.forgetHomeMember(guildId.toString(), userId.toString());
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Failed to remove a member from a server home');
	}
	try {
		await detachSoverixHomeTeamMember(guildId, userId);
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Failed to remove a member from the team of a server home');
	}
}

/**
 * Account deletion, after the user has left every community. onSoverixHomeMemberRemoved has run by then, but it never
 * fails, and activity that was being counted at that moment could have come after it.
 */
export async function deleteSoverixHomeData(userId: UserID, guildIds: ReadonlyArray<GuildID>): Promise<void> {
	const store = getSoverixLevelHotStore();
	for (const guildId of guildIds) {
		await store?.forgetHomeMember(guildId.toString(), userId.toString());
		await detachSoverixHomeTeamMember(guildId, userId);
	}
	await homes.deleteLeftTeams(userId);
	await homes.deletePerson(userId);
}

export async function onSoverixHomeGuildDeleted(guildId: GuildID): Promise<void> {
	try {
		await removeSoverixHomeCover(guildId, 'soverix_home_guild_deleted');
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Failed to remove the home page cover of a deleted guild');
	}
	try {
		await homes.delete(guildId);
		const store = getSoverixLevelHotStore();
		await store?.clearHomeActivity(guildId.toString());
		await store?.clearHomeNewcomers(guildId.toString());
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Failed to clear the home page of a deleted guild');
	}
}
