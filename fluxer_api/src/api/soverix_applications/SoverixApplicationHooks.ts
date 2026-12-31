// SPDX-License-Identifier: AGPL-3.0-or-later

import {createUserID, type GuildID, type RoleID, type UserID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import {dropSoverixOffer} from '@app/api/soverix_applications/SoverixApplicationOffers';
import {
	soverixApplicationRepository as applications,
	readSoverixReviewers,
} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {moveSoverixApplication} from '@app/api/soverix_applications/SoverixApplicationState';
import {DELETED_USER_ID} from '@fluxer/constants/src/UserConstants';

/* Called from upstream code, and from the hooks of the automation and the guild tags. Keep the imports light. */

const report = (error: unknown, guildId: GuildID, userId: UserID | null, text: string) =>
	Logger.error({error, guildId: guildId.toString(), userId: userId?.toString()}, text);

/**
 * The membership exists. Their application is used up, also an open one: staff can add people without it. Never fails
 * the join. An application that stays behind as approved would let them in once more within its 30 days.
 */
export async function afterSoverixMemberJoined(guildId: GuildID, userId: UserID): Promise<void> {
	try {
		const row = await applications.get(guildId, userId);
		if (row?.status === 'open' || row?.status === 'approved') await moveSoverixApplication(row, 'joined');
		await dropSoverixOffer(userId, guildId);
	} catch (error) {
		report(error, guildId, userId, 'Failed to use up an application');
	}
}

/** A reviewer sees what was decided since they got the role, so the time has to be known. */
export async function onSoverixReviewerRolesGained(
	guildId: GuildID,
	userId: UserID,
	roleIds: ReadonlyArray<RoleID>,
): Promise<void> {
	try {
		const {roles} = readSoverixReviewers(await applications.getGuild(guildId));
		for (const roleId of roleIds) {
			if (roles.some(({id}) => id === roleId.toString())) await applications.noteReviewerRole(guildId, userId, roleId);
		}
	} catch (error) {
		report(error, guildId, userId, 'Failed to note a new reviewer of applications');
	}
}

export async function onSoverixReviewerRemoved(guildId: GuildID, userId: UserID): Promise<void> {
	try {
		await applications.forgetReviewerRoles(guildId, userId);
	} catch (error) {
		report(error, guildId, userId, 'Failed to forget a reviewer of applications');
	}
}

/** The guild is gone for good. */
export async function onSoverixApplicationGuildDeleted(guildId: GuildID): Promise<void> {
	try {
		await applications.deleteGuild(guildId);
	} catch (error) {
		report(error, guildId, null, 'Failed to delete the applications of a deleted guild');
	}
}

/** Account deletion. What they decided stays, but not who it was. */
export async function deleteSoverixApplicationData(userId: UserID): Promise<void> {
	await applications.deleteUser(userId);
	const {getKVClient} = await import('@app/api/middleware/ServiceRegistry');
	await getKVClient().del(`svx:app:offers:${userId}`);
	for (const {guild_id: guildId} of await applications.listGuilds()) {
		for (const row of await applications.list(guildId)) {
			if (row.decided_by !== userId && row.inviter_id !== userId) continue;
			await applications.change(row, {
				...(row.decided_by === userId && {decided_by: createUserID(DELETED_USER_ID)}),
				...(row.inviter_id === userId && {inviter_id: null}),
			});
		}
	}
}
