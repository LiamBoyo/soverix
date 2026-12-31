// SPDX-License-Identifier: AGPL-3.0-or-later

import {randomUUID} from 'node:crypto';
import {createGuildID, createInviteCode, type GuildID, type UserID} from '@app/api/BrandedTypes';
import {assertNotBannedFromGuild} from '@app/api/guild/services/GuildBanChecks';
import type {GuildService} from '@app/api/guild/services/GuildService';
import {contentModerationService} from '@app/api/infrastructure/ContentModerationService';
import type {InviteService} from '@app/api/invite/InviteService';
import {Logger} from '@app/api/Logger';
import type {RequestCache} from '@app/api/middleware/RequestCacheMiddleware';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import type {User} from '@app/api/models/User';
import {getSoverixReviewAccess} from '@app/api/soverix_applications/SoverixApplicationAccess';
import {
	applicationAlreadyDecidedError,
	applicationAlreadyOpenError,
	applicationAnswerInvalidError,
	applicationFormChangedError,
	applicationFormUnavailableError,
	applicationRulesNotAcceptedError,
	applicationsPausedError,
	applicationTooEarlyError,
	applicationTooManyOpenError,
	applicationUnknownError,
} from '@app/api/soverix_applications/SoverixApplicationErrors';
import {
	findSoverixPause,
	openSoverixForm,
	readSoverixFormTexts,
} from '@app/api/soverix_applications/SoverixApplicationForm';
import {
	isSoverixApplicationApproved,
	needsSoverixApplication,
} from '@app/api/soverix_applications/SoverixApplicationGate';
import {announceNewSoverixApplication} from '@app/api/soverix_applications/SoverixApplicationNotice';
import {dropSoverixOffer, listSoverixOffers} from '@app/api/soverix_applications/SoverixApplicationOffers';
import {
	soverixApplicationRepository as applications,
	readSoverixQuestions,
	type SoverixApplicationRow,
} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {
	announceSoverixApplication,
	describeSoverixApplicationGuild,
	describeSoverixOwnApplication,
	moveSoverixApplication,
	soverixApplicationUntil,
	soverixReapplyAt,
} from '@app/api/soverix_applications/SoverixApplicationState';
import {assertAccountNotLimited} from '@app/api/user/AccountLimit';
import {assertTierAllows, type TierContext} from '@app/api/user/AccountTier';
import {canUserAccessNsfwContent} from '@app/api/utils/AgeUtils';
import {TierGatedActions} from '@fluxer/constants/src/AccountTierConstants';
import type {JoinSourceType} from '@fluxer/constants/src/GuildConstants';
import {SOVERIX_APPLICATION_MAX_OPEN_PER_USER} from '@fluxer/constants/src/SoverixApplicationConstants';
import {
	findSoverixAnswerProblem,
	normalizeSoverixAnswer,
	type SoverixAnswer,
} from '@fluxer/constants/src/SoverixApplicationRules';
import {ResourceLockedError} from '@fluxer/errors/src/domains/core/ResourceLockedError';
import {GuildVisitAgeRestrictedError} from '@fluxer/errors/src/domains/guild/GuildVisitAgeRestrictedError';
import type {
	SoverixAnsweredQuestion,
	SoverixApplicationOffer,
	SoverixApplicationSubmitRequest,
	SoverixOwnApplication,
	SoverixOwnApplicationsResponse,
	SoverixQuestion,
} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';

/* What applicants do. */

export interface SoverixApplicantRequest {
	user: User;
	inviteService: InviteService;
	guildService: GuildService;
	requestCache: RequestCache;
	tierContext: TierContext;
	ip: string | null;
}

const LOCK_TTL_SECONDS = 30;

/** Two tabs must not send two applications, or get past the number of open ones. */
async function withApplicantLock<T>(userId: UserID, run: () => Promise<T>): Promise<T> {
	const kv = getKVClient();
	const key = `svx:app:lock:${userId}`;
	const token = randomUUID();
	if (!(await kv.acquireLock(key, token, LOCK_TTL_SECONDS))) throw new ResourceLockedError();
	try {
		return await run();
	} finally {
		await kv.releaseLock(key, token);
	}
}

/** The questions as they are now, with the answers. Later changes of the community do not reach them. */
function answerQuestions(
	questions: ReadonlyArray<SoverixQuestion>,
	answers: SoverixApplicationSubmitRequest['answers'],
): Array<SoverixAnsweredQuestion> {
	const given = new Map<string, SoverixAnswer>(answers.map(({id, answer}) => [id, answer]));
	return questions.map((question) => {
		const problem = findSoverixAnswerProblem(question, given.get(question.id));
		if (problem) throw applicationAnswerInvalidError({question_id: question.id, problem});
		const answer = normalizeSoverixAnswer(question, given.get(question.id));
		return {...question, answer: answer as SoverixAnsweredQuestion['answer']};
	});
}

/** What a join would check, so that nobody writes an application that can never be accepted. */
async function assertMayApply({user, tierContext, ip}: SoverixApplicantRequest, guildId: GuildID, nsfw: boolean) {
	if (nsfw && !canUserAccessNsfwContent(user)) throw new GuildVisitAgeRestrictedError();
	assertAccountNotLimited(user);
	assertTierAllows(user, TierGatedActions.GUILD_JOIN, tierContext);
	await assertNotBannedFromGuild(getGuildRepository(), getUserRepository(), {userId: user.id, guildId, ip});
}

export async function submitSoverixApplication(
	request: SoverixApplicantRequest,
	body: SoverixApplicationSubmitRequest,
): Promise<SoverixOwnApplication> {
	const {user, inviteService} = request;
	const guildId = createGuildID(body.guild_id);
	const row = await withApplicantLock(user.id, async () => {
		const form = await openSoverixForm(inviteService, user, {invite: body.invite, guildId});
		const {guild, settings, access, application: previous} = form;
		if (await getGuildRepository().getMember(guildId, user.id)) throw applicationFormUnavailableError();
		await assertMayApply(request, guildId, guild.nsfw);
		const reapplyAt = previous ? soverixReapplyAt(previous, settings) : 0;
		if (reapplyAt === null) throw applicationAlreadyOpenError();
		if (reapplyAt > Date.now()) throw applicationTooEarlyError({retry_at: new Date(reapplyAt).toISOString()});
		const paused = await findSoverixPause(guild);
		if (paused) throw applicationsPausedError({guild_id: guildId.toString(), paused});
		const own = await applications.listByUser(user.id);
		if (own.filter(({status}) => status === 'open').length >= SOVERIX_APPLICATION_MAX_OPEN_PER_USER) {
			throw applicationTooManyOpenError();
		}
		const {rules_version: rulesVersion} = await readSoverixFormTexts(guildId);
		if (rulesVersion !== null && body.rules_version === null) throw applicationRulesNotAcceptedError();
		if (settings.form_version !== body.form_version || rulesVersion !== body.rules_version) {
			throw applicationFormChangedError();
		}
		const answers = answerQuestions(readSoverixQuestions(settings), body.answers);
		for (const {type, answer} of answers) {
			if ((type !== 'short' && type !== 'long') || typeof answer !== 'string') continue;
			const context = {userId: user.id, guildId, channelId: null, messageId: null, surface: 'message_content'} as const;
			contentModerationService.scanText(answer, context);
		}
		const now = new Date();
		const {invite, source} = access;
		const created: SoverixApplicationRow = {
			guild_id: guildId,
			user_id: user.id,
			application_id: randomUUID(),
			status: 'open',
			created_at: now,
			changed_at: now,
			until: soverixApplicationUntil('open', now.getTime()),
			attempt: (previous?.attempt ?? 0) + 1,
			rules_version: rulesVersion,
			rules_accepted_at: rulesVersion === null ? null : now,
			join_source: source,
			invite_code: invite?.code ?? previous?.invite_code ?? null,
			inviter_id: invite?.inviterId ?? previous?.inviter_id ?? null,
			decided_by: null,
			reason: null,
			reason_shared: false,
		};
		const create = () => applications.create(created, answers);
		await (invite ? inviteService.withInviteUse(invite, create) : create());
		return created;
	});
	// It is sent. Nothing after this may tell the applicant that it was not.
	try {
		await dropSoverixOffer(user.id, guildId);
		await announceNewSoverixApplication(guildId, user.id, row.application_id);
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Could not announce a new application');
	}
	await announceSoverixApplication(guildId, user.id);
	return await getOwn(row);
}

async function getOwn(row: SoverixApplicationRow): Promise<SoverixOwnApplication> {
	const [guild, settings] = await Promise.all([
		getGuildRepository().findUnique(row.guild_id),
		applications.getGuild(row.guild_id),
	]);
	if (!guild) throw applicationUnknownError();
	return await describeSoverixOwnApplication(row, guild, settings);
}

/** An open one, or one that was accepted but not used. Also while the instance has applications turned off. */
export async function withdrawSoverixApplication(userId: UserID, guildId: GuildID): Promise<SoverixOwnApplication> {
	const row = await applications.get(guildId, userId);
	if (!row) throw applicationUnknownError();
	const withdrawn =
		row.status === 'open' || row.status === 'approved' ? await moveSoverixApplication(row, 'withdrawn') : null;
	if (!withdrawn) throw applicationAlreadyDecidedError({status: (await applications.get(guildId, userId))?.status});
	return await getOwn(withdrawn);
}

/** For whoever was accepted, but could not be added at that moment. The errors are the ones of a join. */
export async function joinWithSoverixApplication(request: SoverixApplicantRequest, guildId: GuildID): Promise<void> {
	const {user, tierContext, ip} = request;
	const row = await applications.get(guildId, user.id);
	if (!isSoverixApplicationApproved(row)) throw applicationUnknownError();
	if (!(await applications.isEnabled())) {
		throw applicationsPausedError({guild_id: guildId.toString(), paused: 'instance'});
	}
	await addSoverixApplicant(request, row, {tierContext, ip});
}

/** The join itself. The gate sees the approved application and marks it as used. */
export async function addSoverixApplicant(
	{guildService, requestCache}: Pick<SoverixApplicantRequest, 'guildService' | 'requestCache'>,
	row: SoverixApplicationRow,
	joiner: {tierContext?: TierContext; ip?: string | null} = {},
): Promise<void> {
	await guildService.members.addUserToGuild({
		userId: row.user_id,
		guildId: row.guild_id,
		sendJoinMessage: true,
		joinSourceType: row.join_source as JoinSourceType,
		sourceInviteCode: row.invite_code ? createInviteCode(row.invite_code) : undefined,
		inviterId: row.inviter_id ?? undefined,
		requestCache,
		...joiner,
	});
}

async function listOffers(userId: UserID, own: ReadonlyArray<SoverixApplicationRow>) {
	const offers: Array<SoverixApplicationOffer> = [];
	for (const [id, offer] of await listSoverixOffers(userId)) {
		const guildId = createGuildID(BigInt(id));
		const going = own.find((row) => row.guild_id === guildId);
		if (going?.status === 'open' || going?.status === 'approved') continue;
		if (!(await needsSoverixApplication(guildId)) || (await getGuildRepository().getMember(guildId, userId))) continue;
		const guild = await getGuildRepository().findUnique(guildId);
		if (!guild) continue;
		offers.push({
			guild: describeSoverixApplicationGuild(guild),
			invite: offer.invite,
			created_at: new Date(offer.at).toISOString(),
			fresh: !offer.seen,
		});
	}
	return offers;
}

/** The communities whose applications the user may read, with something to read there now or later. */
async function listReviews(guildService: GuildService, userId: UserID) {
	const reviews: SoverixOwnApplicationsResponse['reviews'] = [];
	for (const settings of await applications.listGuilds()) {
		const guildId = settings.guild_id;
		try {
			if (!(await getGuildRepository().getMember(guildId, userId))) continue;
			const rows = await applications.list(guildId);
			if (!settings.enabled && rows.length === 0) continue;
			const auth = await guildService.getGuildAuthenticated({userId, guildId});
			if (!(await getSoverixReviewAccess(auth, settings, guildId, userId))) continue;
			reviews.push({guild_id: guildId.toString(), open: rows.filter(({status}) => status === 'open').length});
		} catch (error) {
			Logger.warn({error, guildId: guildId.toString()}, 'Could not tell whether somebody reviews applications');
		}
	}
	return reviews;
}

export async function listOwnSoverixApplications(
	guildService: GuildService,
	userId: UserID,
): Promise<SoverixOwnApplicationsResponse> {
	const rows = await applications.listByUser(userId);
	const [enabled, own, offers, reviews] = await Promise.all([
		applications.isEnabled(),
		// Of a community that is just being deleted there is nothing to show.
		Promise.all(rows.map((row) => getOwn(row).catch(() => null))),
		listOffers(userId, rows),
		listReviews(guildService, userId),
	]);
	return {
		enabled,
		applications: own
			.filter((application) => application !== null)
			.sort((left, right) => right.changed_at.localeCompare(left.changed_at)),
		offers,
		reviews: enabled ? reviews : [],
	};
}

/** The reason is in it whether it was shared or not. Who decided is not. */
export async function exportSoverixApplications(userId: UserID): Promise<Array<Record<string, unknown>>> {
	return await Promise.all(
		(await applications.listByUser(userId)).map(async (row) => ({
			guild_id: row.guild_id.toString(),
			status: row.status,
			attempt: row.attempt,
			created_at: row.created_at.toISOString(),
			changed_at: row.changed_at.toISOString(),
			rules_version: row.rules_version,
			rules_accepted_at: row.rules_accepted_at?.toISOString() ?? null,
			invite_code: row.invite_code,
			reason: row.reason,
			answers: await applications.getAnswers(row),
		})),
	);
}
