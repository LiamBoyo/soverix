// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {getSoverixLevelHotStore} from '@app/api/soverix_levels/SoverixLevelHotStore';
import {soverixServerHomeRepository as homes} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import {listSoverixHomeLeftTeams} from '@app/api/soverix_server_home/SoverixServerHomeTeam';
import type {SoverixHomePrivacyResponse} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';

/*
 * A user can choose not to appear on any home page. Then no page names them and their activity is not counted for the
 * week. The global XP and the leaderboard have their own settings.
 */

export async function isSoverixHomePersonShown(userId: UserID): Promise<boolean> {
	return (await homes.getPerson(userId))?.shown !== false;
}

export async function getSoverixHomePrivacy(userId: UserID): Promise<SoverixHomePrivacyResponse> {
	return {shown: await isSoverixHomePersonShown(userId), left_teams: await listSoverixHomeLeftTeams(userId)};
}

/**
 * Stores the choice first and forgets the week after. Whoever counts looks at the choice again afterwards (see
 * countSoverixHomeActivity), so nothing that was on its way stays.
 */
export async function setSoverixHomePersonShown(userId: UserID, shown: boolean): Promise<void> {
	await homes.upsertPerson({user_id: userId, shown, updated_at: new Date()});
	const store = getSoverixLevelHotStore();
	if (shown || !store) return;
	for (const {id} of await getGuildRepository().listUserGuilds(userId)) {
		await store.forgetHomeMember(id.toString(), userId.toString());
	}
}
