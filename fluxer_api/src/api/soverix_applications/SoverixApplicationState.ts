// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import type {GatewayDispatchEvent} from '@app/api/constants/Gateway';
import {Logger} from '@app/api/Logger';
import type {Guild} from '@app/api/models/Guild';
import type {SoverixApplicationNoticeKind} from '@app/api/soverix_applications/SoverixApplicationNotice';
import {
	soverixApplicationRepository as applications,
	type SoverixApplicationChange,
	type SoverixApplicationGuildRow,
	type SoverixApplicationRow,
} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {
	SOVERIX_APPLICATION_DAYS,
	SOVERIX_APPLICATION_DEFAULT_COOLDOWN_DAYS,
	SOVERIX_APPLICATION_STATE_EVENT,
	SOVERIX_APPLICATION_WITHDRAWN_COOLDOWN_MS,
	type SoverixApplicationStatus,
} from '@fluxer/constants/src/SoverixApplicationConstants';
import type {
	SoverixApplicationGuild,
	SoverixApplicationStateEvent,
	SoverixOwnApplication,
} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';
import {ms} from 'itty-time';

/* The life of an application, and how the applicant sees it. Keep the imports light: the join hooks come here. */

export const SOVERIX_DAY_MS = ms('1 day');

export const soverixApplicationUntil = (status: SoverixApplicationStatus, since: number): Date =>
	new Date(since + SOVERIX_APPLICATION_DAYS[status] * SOVERIX_DAY_MS);

/** Nobody has to decide about these any more, and nobody needs to read them. */
const WITHOUT_ANSWERS: ReadonlySet<SoverixApplicationStatus> = new Set(['withdrawn', 'expired', 'closed']);

export const soverixCooldownDays = (guild: SoverixApplicationGuildRow | null): number =>
	guild?.cooldown_days ?? SOVERIX_APPLICATION_DEFAULT_COOLDOWN_DAYS;

/** When they can apply again, in milliseconds. null: not while this one goes on. */
export function soverixReapplyAt(row: SoverixApplicationRow, guild: SoverixApplicationGuildRow | null): number | null {
	const changedAt = row.changed_at.getTime();
	if (row.status === 'open' || row.status === 'approved') return null;
	if (row.status === 'rejected') return changedAt + soverixCooldownDays(guild) * SOVERIX_DAY_MS;
	return row.status === 'withdrawn' ? changedAt + SOVERIX_APPLICATION_WITHDRAWN_COOLDOWN_MS : changedAt;
}

export const describeSoverixApplicationGuild = ({id, name, iconHash}: Guild): SoverixApplicationGuild => ({
	id: id.toString(),
	name,
	icon: iconHash,
});

export async function describeSoverixOwnApplication(
	row: SoverixApplicationRow,
	guild: Guild,
	settings: SoverixApplicationGuildRow | null,
): Promise<SoverixOwnApplication> {
	const reapplyAt = soverixReapplyAt(row, settings);
	return {
		guild: describeSoverixApplicationGuild(guild),
		application_id: row.application_id,
		status: row.status,
		created_at: row.created_at.toISOString(),
		changed_at: row.changed_at.toISOString(),
		answers: await applications.getAnswers(row),
		reason: row.reason_shared ? row.reason : null,
		until: row.until.toISOString(),
		reapply_at: reapplyAt === null ? null : new Date(reapplyAt).toISOString(),
	};
}

/** For every device of the applicant. A lost event only means that they learn it with their next request. */
export async function announceSoverixApplication(guildId: GuildID, userId: UserID): Promise<void> {
	try {
		const {getGatewayService} = await import('@app/api/middleware/ServiceRegistry');
		const {getGuildRepository} = await import('@app/api/middleware/ServiceSingletons');
		const [row, settings, guild] = await Promise.all([
			applications.get(guildId, userId),
			applications.getGuild(guildId),
			getGuildRepository().findUnique(guildId),
		]);
		const data: SoverixApplicationStateEvent = {
			guild_id: guildId.toString(),
			application: row && guild ? await describeSoverixOwnApplication(row, guild, settings) : null,
		};
		await getGatewayService().dispatchPresence({
			userId,
			event: SOVERIX_APPLICATION_STATE_EVENT as GatewayDispatchEvent,
			data,
		});
	} catch (error) {
		Logger.warn({error, userId: userId.toString()}, 'Could not send the state of an application');
	}
}

/**
 * Gives an application its next status. null: somebody else changed it first, and nothing happened here. `notice` is
 * the message that the applicant gets.
 */
export async function moveSoverixApplication(
	row: SoverixApplicationRow,
	status: SoverixApplicationStatus,
	change: Pick<SoverixApplicationChange, 'decided_by' | 'reason' | 'reason_shared'> = {},
	notice: SoverixApplicationNoticeKind | null = null,
): Promise<SoverixApplicationRow | null> {
	const now = Date.now();
	const moved = await applications.change(row, {
		...change,
		status,
		changed_at: new Date(now),
		until: soverixApplicationUntil(status, now),
	});
	if (!moved) return null;
	if (WITHOUT_ANSWERS.has(status)) await applications.deleteAnswers(moved);
	await announceSoverixApplication(row.guild_id, row.user_id);
	if (notice) await tellSoverixApplicant(moved, notice);
	return moved;
}

/** Never fails the decision itself: the page of the applicant shows it too. */
export async function tellSoverixApplicant(
	row: SoverixApplicationRow,
	kind: SoverixApplicationNoticeKind,
): Promise<void> {
	try {
		const {getWorkerService} = await import('@app/api/middleware/ServiceRegistry');
		await getWorkerService().addJob('soverixApplicationNotice', {
			guild_id: row.guild_id.toString(),
			user_id: row.user_id.toString(),
			application_id: row.application_id,
			kind,
		});
	} catch (error) {
		Logger.error({error, userId: row.user_id.toString()}, 'Could not queue the message about an application');
	}
}
