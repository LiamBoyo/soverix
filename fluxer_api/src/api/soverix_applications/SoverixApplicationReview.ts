// SPDX-License-Identifier: AGPL-3.0-or-later

import {createUserID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import {assertNotBannedFromGuild} from '@app/api/guild/services/GuildBanChecks';
import type {GuildService} from '@app/api/guild/services/GuildService';
import {Logger} from '@app/api/Logger';
import type {RequestCache} from '@app/api/middleware/RequestCacheMiddleware';
import {getGuildAuditLogService, getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {
	canSeeSoverixApplication,
	isSoverixGuildAdministrator,
	type SoverixReviewAccess,
} from '@app/api/soverix_applications/SoverixApplicationAccess';
import {
	applicantBannedError,
	applicantGoneError,
	applicationAlreadyDecidedError,
	applicationUnknownError,
} from '@app/api/soverix_applications/SoverixApplicationErrors';
import {
	soverixApplicationRepository as applications,
	type SoverixApplicationRow,
} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {addSoverixApplicant} from '@app/api/soverix_applications/SoverixApplicationService';
import {
	moveSoverixApplication,
	soverixApplicationUntil,
	tellSoverixApplicant,
} from '@app/api/soverix_applications/SoverixApplicationState';
import type {SoverixGuildAuth} from '@app/api/soverix_automation/SoverixCaseAccess';
import {mapUserToPartialResponse} from '@app/api/user/UserMappers';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {
	SOVERIX_APPLICATION_AUDIT_KEYS,
	SOVERIX_APPLICATION_LISTS,
	SOVERIX_APPLICATION_PAGE_SIZE,
	type SoverixApplicationList,
	type SoverixApplicationStatus,
} from '@fluxer/constants/src/SoverixApplicationConstants';
import {DELETED_USER_ID, UserFlags} from '@fluxer/constants/src/UserConstants';
import {BannedFromGuildError} from '@fluxer/errors/src/domains/guild/BannedFromGuildError';
import {IpBannedFromGuildError} from '@fluxer/errors/src/domains/guild/IpBannedFromGuildError';
import {MaxGuildMembersError} from '@fluxer/errors/src/domains/guild/MaxGuildMembersError';
import {MaxGuildsError} from '@fluxer/errors/src/domains/guild/MaxGuildsError';
import {AccountLimitedError} from '@fluxer/errors/src/domains/user/AccountLimitedError';
import type {
	SoverixApplicationDecisionRequest,
	SoverixApplicationDecisionResponse,
	SoverixApplicationJoinProblem,
	SoverixApplicationListResponse,
	SoverixApplicationPerson,
	SoverixReviewedApplication,
} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';
import {snowflakeToDate} from '@fluxer/snowflake/src/Snowflake';

/* What reviewers do. The controller checks the access before it calls anything here. */

export interface SoverixReviewer {
	auth: SoverixGuildAuth;
	guildId: GuildID;
	userId: UserID;
	access: SoverixReviewAccess;
	guildService: GuildService;
	requestCache: RequestCache;
}

const GONE_FLAGS = UserFlags.DELETED | UserFlags.SELF_DELETED | UserFlags.DISABLED;

export async function describeSoverixPeople(ids: Iterable<UserID>): Promise<(id: UserID) => SoverixApplicationPerson> {
	const known = [...new Set(ids)].filter((id) => id !== createUserID(DELETED_USER_ID));
	const users = known.length > 0 ? await getUserRepository().listUsers(known) : [];
	const byId = new Map(users.map((user) => [user.id, user]));
	return (id) => {
		const user = byId.get(id);
		return {user_id: id.toString(), user: user ? mapUserToPartialResponse(user) : null};
	};
}

async function describeAll(
	guildId: GuildID,
	rows: ReadonlyArray<SoverixApplicationRow>,
): Promise<Array<SoverixReviewedApplication>> {
	const ids = rows.flatMap((row) => [row.user_id, row.decided_by]).filter((id): id is UserID => id !== null);
	const person = await describeSoverixPeople(ids);
	return await Promise.all(
		rows.map(async (row) => ({
			application_id: row.application_id,
			applicant: person(row.user_id),
			status: row.status,
			created_at: row.created_at.toISOString(),
			changed_at: row.changed_at.toISOString(),
			until: row.until.toISOString(),
			answers: await applications.getAnswers(row),
			attempt: row.attempt,
			account_created_at: snowflakeToDate(BigInt(row.user_id)).toISOString(),
			decided_by: row.decided_by === null ? null : person(row.decided_by),
			reason: row.reason,
			reason_shared: row.reason_shared,
			banned: row.status === 'open' && (await getGuildRepository().getBan(guildId, row.user_id)) !== null,
		})),
	);
}

async function canBan(auth: SoverixGuildAuth, userId: UserID): Promise<boolean> {
	if (await isSoverixGuildAdministrator(auth, userId)) return true;
	return ((await auth.getMyPermissions()) & Permissions.BAN_MEMBERS) !== 0n;
}

/** Open ones: whoever waits longest comes first. The others: the latest decision comes first. */
const orderOf = (row: SoverixApplicationRow, list: SoverixApplicationList): string => {
	const time = list === 'open' ? row.created_at.getTime() : Number.MAX_SAFE_INTEGER - row.changed_at.getTime();
	return `${String(time).padStart(16, '0')}:${row.user_id}`;
};

export async function listSoverixApplications(
	{auth, guildId, userId, access}: SoverixReviewer,
	{list, after}: {list: SoverixApplicationList; after?: string},
): Promise<SoverixApplicationListResponse> {
	const rows = await applications.list(guildId);
	const statuses: ReadonlyArray<SoverixApplicationStatus> = SOVERIX_APPLICATION_LISTS[list];
	const listed = rows
		.filter((row) => statuses.includes(row.status) && canSeeSoverixApplication(access, row))
		.map((row) => ({row, order: orderOf(row, list)}))
		.filter(({order}) => after === undefined || order > after)
		.sort((left, right) => (left.order < right.order ? -1 : 1));
	const page = listed.slice(0, SOVERIX_APPLICATION_PAGE_SIZE);
	return {
		applications: await describeAll(
			guildId,
			page.map(({row}) => row),
		),
		next: listed.length > page.length ? (page.at(-1)?.order ?? null) : null,
		open: rows.filter(({status}) => status === 'open').length,
		can_ban: await canBan(auth, userId),
		since: access.since?.toISOString() ?? null,
	};
}

async function describeOne(guildId: GuildID, row: SoverixApplicationRow): Promise<SoverixReviewedApplication> {
	const [application] = await describeAll(guildId, [row]);
	return application!;
}

/** Why somebody cannot become a member at all. Such an application stays open: the reviewer decides what to do. */
async function assertCanBecomeMember(row: SoverixApplicationRow): Promise<void> {
	const user = await getUserRepository().findUnique(row.user_id);
	if (!user || (user.flags & GONE_FLAGS) !== 0n || user.pendingDeletionAt !== null) throw applicantGoneError();
	try {
		await assertNotBannedFromGuild(getGuildRepository(), getUserRepository(), {
			userId: row.user_id,
			guildId: row.guild_id,
		});
	} catch (error) {
		if (error instanceof BannedFromGuildError || error instanceof IpBannedFromGuildError) throw applicantBannedError();
		throw error;
	}
}

function nameJoinProblem(error: unknown): SoverixApplicationJoinProblem {
	if (error instanceof MaxGuildsError) return 'guild_limit';
	if (error instanceof MaxGuildMembersError) return 'guild_full';
	return error instanceof AccountLimitedError ? 'account' : 'other';
}

async function throwAlreadyDecided(guildId: GuildID, applicantId: UserID): Promise<never> {
	const row = await applications.get(guildId, applicantId);
	if (!row) throw applicationUnknownError();
	const person = await describeSoverixPeople(row.decided_by === null ? [] : [row.decided_by]);
	throw applicationAlreadyDecidedError({
		status: row.status,
		decided_by: row.decided_by === null ? null : person(row.decided_by),
	});
}

/**
 * Accepts it and makes them a member at once. When that does not work they have 30 days to join on their own. null:
 * somebody else decided first.
 */
export async function acceptSoverixApplication(
	deps: Pick<SoverixReviewer, 'guildService' | 'requestCache'>,
	row: SoverixApplicationRow,
	decidedBy: UserID | null,
): Promise<{row: SoverixApplicationRow; problem: SoverixApplicationJoinProblem | null} | null> {
	await assertCanBecomeMember(row);
	const approved = await moveSoverixApplication(row, 'approved', {decided_by: decidedBy});
	if (!approved) return null;
	let problem: SoverixApplicationJoinProblem | null = null;
	try {
		await addSoverixApplicant(deps, approved);
	} catch (error) {
		problem = nameJoinProblem(error);
		Logger.info(
			{error, guildId: row.guild_id.toString(), userId: row.user_id.toString()},
			'An accepted applicant could not be added',
		);
	}
	await tellSoverixApplicant(approved, problem ? 'approved' : 'joined');
	return {row: (await applications.get(row.guild_id, row.user_id)) ?? approved, problem};
}

async function recordDecision(reviewer: SoverixReviewer, applicantId: UserID, action: string): Promise<void> {
	try {
		await getGuildAuditLogService().record({
			guildId: reviewer.guildId,
			userId: reviewer.userId,
			action: AuditLogActionType.MEMBER_UPDATE,
			targetId: applicantId,
			changes: [{key: SOVERIX_APPLICATION_AUDIT_KEYS.decision, new_value: action}],
		});
	} catch (error) {
		Logger.error({error, guildId: reviewer.guildId.toString()}, 'Could not log the decision about an application');
	}
}

export async function decideSoverixApplication(
	reviewer: SoverixReviewer,
	applicantId: UserID,
	request: SoverixApplicationDecisionRequest,
): Promise<SoverixApplicationDecisionResponse> {
	const {auth, guildId, userId, guildService} = reviewer;
	const {action, application_id: applicationId, reason, share_reason: shareReason} = request;
	const row = await applications.get(guildId, applicantId);
	if (!row || row.application_id !== applicationId) throw applicationUnknownError();
	if (row.status !== 'open') return await throwAlreadyDecided(guildId, applicantId);
	// Before the decision: a rejection must not stay behind because the ban is not allowed.
	if (action === 'ban') await auth.checkPermission(Permissions.BAN_MEMBERS);
	if (action === 'accept') {
		const accepted = await acceptSoverixApplication(reviewer, row, userId);
		if (!accepted) return await throwAlreadyDecided(guildId, applicantId);
		await recordDecision(reviewer, applicantId, action);
		return {
			application: await describeOne(guildId, accepted.row),
			join_problem: accepted.problem,
			ban_failed: false,
		};
	}
	const rejected = await moveSoverixApplication(
		row,
		'rejected',
		{decided_by: userId, reason, reason_shared: shareReason && reason !== null},
		'rejected',
	);
	if (!rejected) return await throwAlreadyDecided(guildId, applicantId);
	await recordDecision(reviewer, applicantId, action);
	let banFailed = false;
	if (action === 'ban') {
		try {
			await guildService.moderation.banMember({userId, guildId, targetId: applicantId, reason});
		} catch (error) {
			banFailed = true;
			Logger.warn({error, guildId: guildId.toString()}, 'Could not ban an applicant who was rejected');
		}
	}
	return {application: await describeOne(guildId, rejected), join_problem: null, ban_failed: banFailed};
}

/** When the reason and the answers of a rejected one go away. The rest may stay until they can apply again. */
export const isSoverixRejectionReadable = (row: SoverixApplicationRow): boolean =>
	Date.now() < soverixApplicationUntil('rejected', row.changed_at.getTime()).getTime();
