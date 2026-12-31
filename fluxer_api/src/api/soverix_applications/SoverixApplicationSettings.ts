// SPDX-License-Identifier: AGPL-3.0-or-later

import {createChannelID, createRoleID, createUserID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import {mapGuildToGuildResponse} from '@app/api/guild/GuildModel';
import {onGuildVisitSettingsChanged} from '@app/api/guild/visits/GuildVisitLifecycle';
import {emitGuildUpdated} from '@app/api/infrastructure/events/DomainEvents';
import {parseInviteCodeList} from '@app/api/instance/AutoJoinInviteCodes';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import {getGuildAuditLogService, getGuildRepository, getInviteRepository} from '@app/api/middleware/ServiceSingletons';
import {
	isSoverixGuildAdministrator,
	listSoverixReviewers,
} from '@app/api/soverix_applications/SoverixApplicationAccess';
import {
	applicationChannelUnavailableError,
	applicationOpenLeftError,
	applicationQuestionsEmptyError,
	applicationReviewerInvalidError,
	applicationSingleCommunityError,
	applicationsDisabledError,
} from '@app/api/soverix_applications/SoverixApplicationErrors';
import {readSoverixFormTexts} from '@app/api/soverix_applications/SoverixApplicationForm';
import {isSoverixSingleCommunity} from '@app/api/soverix_applications/SoverixApplicationGate';
import {
	soverixApplicationRepository as applications,
	readSoverixQuestions,
	readSoverixReviewers,
	type SoverixApplicationGuildRow,
	type SoverixReviewers,
} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {describeSoverixPeople} from '@app/api/soverix_applications/SoverixApplicationReview';
import {soverixCooldownDays} from '@app/api/soverix_applications/SoverixApplicationState';
import {
	canEveryoneViewSoverixChannel,
	findSoverixAutomationChannel,
	getSoverixEveryonePermissions,
} from '@app/api/soverix_automation/SoverixAutomationChannels';
import type {SoverixGuildAuth} from '@app/api/soverix_automation/SoverixCaseAccess';
import {getSoverixViewableChannels} from '@app/api/soverix_server_home/SoverixServerHomeAccess';
import {assertSoverixHomeNoticeAllowed} from '@app/api/soverix_server_home/SoverixServerHomeContent';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {GuildFeatures} from '@fluxer/constants/src/GuildConstants';
import {
	SOVERIX_APPLICATION_AUDIT_KEYS as AUDIT_KEYS,
	SOVERIX_APPLICATIONS_FEATURE,
} from '@fluxer/constants/src/SoverixApplicationConstants';
import {MissingPermissionsError} from '@fluxer/errors/src/domains/core/MissingPermissionsError';
import type {
	SoverixApplicationSettingsRequest,
	SoverixApplicationSettingsResponse,
	SoverixApplicationWarning,
	SoverixQuestion,
} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';

/* How a community takes applications. Changes run under the update lock of the guild. */

/**
 * The mark for the clients. Turning it on also turns the preview off, which would let everybody read without an
 * application: the owner can turn it on again on purpose.
 */
async function setFeature(guildId: GuildID, on: boolean, actorId: UserID): Promise<void> {
	const guilds = getGuildRepository();
	const guild = await guilds.findUnique(guildId);
	if (!guild || guild.features.has(SOVERIX_APPLICATIONS_FEATURE) === on) return;
	const features = new Set<string>(guild.features);
	if (on) {
		features.add(SOVERIX_APPLICATIONS_FEATURE);
		features.delete(GuildFeatures.VISITS_ENABLED);
	} else {
		features.delete(SOVERIX_APPLICATIONS_FEATURE);
	}
	const updated = await guilds.upsertPartial(guildId, {features}, guild.toRow());
	await getGatewayService().dispatchGuild({guildId, event: 'GUILD_UPDATE', data: mapGuildToGuildResponse(updated)});
	await onGuildVisitSettingsChanged({guildId, before: guild, after: updated});
	emitGuildUpdated({previous: guild, updated, actorId});
}

/** Keeps the time of whoever was chosen before. */
async function chooseReviewers(
	guildId: GuildID,
	previous: SoverixReviewers,
	request: SoverixApplicationSettingsRequest,
): Promise<SoverixReviewers> {
	const guilds = getGuildRepository();
	const now = new Date().toISOString();
	const current = await listSoverixReviewers(guildId, previous);
	const roles = [...new Set(request.reviewer_role_ids?.map(String) ?? current.roles.map(({entry}) => entry.id))];
	const users = [...new Set(request.reviewer_user_ids?.map(String) ?? current.users.map(({id}) => id))];
	for (const id of roles) {
		const role = id === guildId.toString() ? null : await guilds.getRole(createRoleID(BigInt(id)), guildId);
		if (!role) throw applicationReviewerInvalidError({role_id: id});
	}
	for (const id of users) {
		if (!(await guilds.getMember(guildId, createUserID(BigInt(id))))) {
			throw applicationReviewerInvalidError({user_id: id});
		}
	}
	const sinceRole = (id: string) => current.roles.find(({entry}) => entry.id === id)?.entry.added_at ?? now;
	const sinceUser = (id: string) => current.users.find((entry) => entry.id === id)?.added_at ?? now;
	return {
		roles: roles.map((id) => ({id, added_at: sinceRole(id)})),
		users: users.map((id) => ({id, added_at: sinceUser(id)})),
	};
}

const idsOf = ({roles, users}: SoverixReviewers) => [...roles, ...users].map(({id}) => id).sort();

async function assertQuestionsAllowed(
	guildId: GuildID,
	userId: UserID,
	previous: ReadonlyArray<SoverixQuestion>,
	next: ReadonlyArray<SoverixQuestion>,
): Promise<void> {
	const known = new Set(previous.flatMap(({text, options}) => [text, ...options]));
	for (const text of next.flatMap((question) => [question.text, ...question.options])) {
		if (!known.has(text)) await assertSoverixHomeNoticeAllowed(guildId, userId, text);
	}
}

const countOpen = async (guildId: GuildID): Promise<number> =>
	(await applications.list(guildId)).filter(({status}) => status === 'open').length;

/** Call it under the update lock of the guild. */
export async function updateSoverixApplicationSettings(
	auth: SoverixGuildAuth,
	guildId: GuildID,
	userId: UserID,
	request: SoverixApplicationSettingsRequest,
): Promise<void> {
	const row = await applications.getGuild(guildId);
	const wasEnabled = row?.enabled ?? false;
	const enabled = request.enabled ?? wasEnabled;
	const questions = readSoverixQuestions(row);
	const nextQuestions = request.questions ?? questions;
	const questionsChanged = JSON.stringify(questions) !== JSON.stringify(nextQuestions);
	if (enabled && nextQuestions.length === 0) throw applicationQuestionsEmptyError();
	if (enabled && !wasEnabled) {
		if (!(await applications.isEnabled())) throw applicationsDisabledError();
		if (await isSoverixSingleCommunity(guildId)) throw applicationSingleCommunityError();
	}
	if (questionsChanged) await assertQuestionsAllowed(guildId, userId, questions, nextQuestions);
	const previousReviewers = readSoverixReviewers(row);
	let reviewers = previousReviewers;
	if (request.reviewer_role_ids || request.reviewer_user_ids) {
		reviewers = await chooseReviewers(guildId, previousReviewers, request);
		const changed = JSON.stringify(idsOf(reviewers)) !== JSON.stringify(idsOf(previousReviewers));
		if (changed && !(await isSoverixGuildAdministrator(auth, userId))) throw new MissingPermissionsError();
	}
	const channelId = request.channel_id === undefined ? (row?.channel_id ?? null) : request.channel_id;
	const channel = channelId === null ? null : createChannelID(BigInt(channelId));
	if (channel !== null && channel !== row?.channel_id) {
		const viewable = await getSoverixViewableChannels(guildId, userId);
		if (!viewable.has(channel) || !(await findSoverixAutomationChannel(guildId, channel))) {
			throw applicationChannelUnavailableError();
		}
	}
	const turnsOff = wasEnabled && !enabled;
	const open = turnsOff ? await countOpen(guildId) : 0;
	if (open > 0 && !request.open_applications) throw applicationOpenLeftError({open_count: open});
	const leftovers = open > 0 && request.open_applications !== 'keep' ? (request.open_applications ?? null) : null;
	let settled = {leftovers: row?.leftovers ?? null, leftovers_by: row?.leftovers_by ?? null};
	if (turnsOff) settled = {leftovers, leftovers_by: leftovers && userId};
	else if (enabled) settled = {leftovers: null, leftovers_by: null};
	const updated: SoverixApplicationGuildRow = {
		guild_id: guildId,
		enabled,
		questions: JSON.stringify(nextQuestions),
		form_version: (row?.form_version ?? 0) + (questionsChanged ? 1 : 0),
		reviewers: JSON.stringify(reviewers),
		cooldown_days: request.cooldown_days ?? soverixCooldownDays(row),
		channel_id: channel,
		...settled,
		updated_by: userId,
		updated_at: new Date(),
	};
	await applications.upsertGuild(updated);
	await setFeature(guildId, enabled, userId);
	if (leftovers) {
		for (const {status, user_id: applicantId} of await applications.list(guildId)) {
			if (status === 'open') await applications.due.schedule(guildId, applicantId, Date.now());
		}
	}
	const auditLog = getGuildAuditLogService();
	const snapshot = (from: SoverixApplicationGuildRow | null) => ({
		[AUDIT_KEYS.enabled]: from?.enabled ?? false,
		[AUDIT_KEYS.cooldown]: soverixCooldownDays(from),
		[AUDIT_KEYS.channel]: from?.channel_id?.toString() ?? null,
	});
	const changes = [
		...(auditLog.computeChanges(snapshot(row), snapshot(updated)) ?? []),
		...(questionsChanged ? [{key: AUDIT_KEYS.questions, new_value: true}] : []),
		...(JSON.stringify(idsOf(reviewers)) === JSON.stringify(idsOf(previousReviewers))
			? []
			: [{key: AUDIT_KEYS.reviewers, new_value: true}]),
		...(open > 0 ? [{key: AUDIT_KEYS.leftovers, new_value: request.open_applications}] : []),
	];
	if (changes.length === 0) return;
	await auditLog.record({guildId, userId, action: AuditLogActionType.GUILD_UPDATE, targetId: guildId, changes});
}

async function findWarnings(
	guildId: GuildID,
	row: SoverixApplicationGuildRow | null,
): Promise<Array<SoverixApplicationWarning>> {
	const warnings: Array<SoverixApplicationWarning> = [];
	if (row?.channel_id) {
		const channel = await findSoverixAutomationChannel(guildId, row.channel_id);
		if (!channel) warnings.push('channel_missing');
		else if (canEveryoneViewSoverixChannel(channel, guildId, await getSoverixEveryonePermissions(guildId))) {
			warnings.push('channel_public');
		}
	}
	const guild = await getGuildRepository().findUnique(guildId);
	if (row?.enabled && guild?.features.has(GuildFeatures.VISITS_ENABLED)) warnings.push('preview_on');
	for (const code of parseInviteCodeList(Config.instance.autoJoinInviteCode)) {
		if ((await getInviteRepository().findUnique(code as never))?.guildId === guildId) {
			warnings.push('auto_join');
			break;
		}
	}
	if ((await readSoverixFormTexts(guildId)).rules_version === null) warnings.push('no_rules');
	return warnings;
}

export async function getSoverixApplicationSettings(
	auth: SoverixGuildAuth,
	guildId: GuildID,
	userId: UserID,
): Promise<SoverixApplicationSettingsResponse> {
	const row = await applications.getGuild(guildId);
	const {roles, users} = await listSoverixReviewers(guildId, readSoverixReviewers(row));
	const userIds = users.map(({id}) => createUserID(BigInt(id)));
	const person = await describeSoverixPeople(userIds);
	return {
		available: await applications.isEnabled(),
		enabled: row?.enabled ?? false,
		questions: readSoverixQuestions(row),
		reviewer_role_ids: roles.map(({entry}) => entry.id),
		reviewers: userIds.map(person),
		cooldown_days: soverixCooldownDays(row),
		channel_id: row?.channel_id?.toString() ?? null,
		open_count: await countOpen(guildId),
		can_choose_reviewers: await isSoverixGuildAdministrator(auth, userId),
		warnings: await findWarnings(guildId, row),
	};
}
