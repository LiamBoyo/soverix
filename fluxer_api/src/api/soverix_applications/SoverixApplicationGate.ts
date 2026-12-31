// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import {
	applicationRequiredError,
	applicationsPausedError,
} from '@app/api/soverix_applications/SoverixApplicationErrors';
import {saveSoverixOffer} from '@app/api/soverix_applications/SoverixApplicationOffers';
import {
	soverixApplicationRepository as applications,
	type SoverixApplicationRow,
} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {GuildFeatures} from '@fluxer/constants/src/GuildConstants';
import {SOVERIX_APPLICATIONS_FEATURE} from '@fluxer/constants/src/SoverixApplicationConstants';

/* Whether somebody may become a member. Every way in leads here (GuildMemberOperationsService). Keep the imports light. */

export interface SoverixJoin {
	guildId: GuildID;
	userId: UserID;
	isBot: boolean;
	/** Staff adds them from the admin panel, or the system does. */
	byStaff: boolean;
	source: number;
	inviteCode: string | null;
}

/** Every account of the instance is a member there. The settings refuse it too, but staff can choose it later. */
export async function isSoverixSingleCommunity(guildId: GuildID): Promise<boolean> {
	const {getInstanceConfigRepository} = await import('@app/api/middleware/ServiceSingletons');
	const policy = await getInstanceConfigRepository().getInstancePolicyConfig();
	return policy.single_community_enabled && policy.single_community_guild_id === guildId.toString();
}

/** Whether nobody can join there without an application. */
export async function needsSoverixApplication(guildId: GuildID): Promise<boolean> {
	return (await applications.getGuild(guildId))?.enabled === true && !(await isSoverixSingleCommunity(guildId));
}

/** Without the preview of an application community, nothing of it is shown to anybody who is not a member. */
export const isSoverixPreviewClosed = ({features}: {features: ReadonlySet<string>}): boolean =>
	features.has(SOVERIX_APPLICATIONS_FEATURE) && !features.has(GuildFeatures.VISITS_ENABLED);

/** Whether their application lets them in. */
export const isSoverixApplicationApproved = (row: SoverixApplicationRow | null): row is SoverixApplicationRow =>
	row?.status === 'approved' && row.until.getTime() > Date.now();

/** For a visit that cannot start: like a join, it says that they have to apply. Returns when they may already join. */
export async function offerSoverixApplication(
	visit: Pick<SoverixJoin, 'guildId' | 'userId' | 'source'> & {inviteCode?: string},
): Promise<void> {
	await assertSoverixApplicationApproved({
		...visit,
		isBot: false,
		byStaff: false,
		inviteCode: visit.inviteCode ?? null,
	});
}

/**
 * Throws unless they may join. Returns the application that lets them in, if there is one. A failure here fails the
 * join: nobody gets in because a table could not be read.
 */
export async function assertSoverixApplicationApproved(join: SoverixJoin): Promise<SoverixApplicationRow | null> {
	const {guildId, userId, isBot, byStaff, source, inviteCode} = join;
	if (isBot || byStaff) return null;
	const row = await applications.get(guildId, userId);
	const approved = isSoverixApplicationApproved(row) ? row : null;
	if (!(await needsSoverixApplication(guildId))) return approved;
	const data = {guild_id: guildId.toString()};
	// Turned off on the instance, these communities stay closed. They must not open up because of a switch.
	const paused = !(await applications.isEnabled());
	if (approved && !paused) return approved;
	try {
		await saveSoverixOffer(userId, guildId, {invite: inviteCode, source, at: Date.now(), seen: false});
	} catch (error) {
		Logger.warn({error, ...data}, 'Could not keep the offer of an application');
	}
	throw paused ? applicationsPausedError(data) : applicationRequiredError(data);
}
