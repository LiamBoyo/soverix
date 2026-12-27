// SPDX-License-Identifier: AGPL-3.0-or-later

import {createHash, randomUUID} from 'node:crypto';
import type {ChannelID, GuildID, UserID} from '@app/api/BrandedTypes';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import {GuildMemberAuditService} from '@app/api/guild/services/member/GuildMemberAuditService';
import {GuildMemberEventService} from '@app/api/guild/services/member/GuildMemberEventService';
import {withGuildMemberRoleWriteLock} from '@app/api/guild/services/member/GuildMemberRoleWriteLock';
import {GuildMemberSearchIndexService} from '@app/api/guild/services/member/GuildMemberSearchIndexService';
import {Logger} from '@app/api/Logger';
import {createRequestCache} from '@app/api/middleware/RequestCacheMiddleware';
import {getGatewayService, getKVClient} from '@app/api/middleware/ServiceRegistry';
import {
	getCacheService,
	getGuildAuditLogService,
	getGuildRepository,
	getUserCacheService,
	getUserRepository,
} from '@app/api/middleware/ServiceSingletons';
import {recordSoverixCase, type SoverixSanctionReason} from '@app/api/soverix_automation/SoverixCaseHooks';
import type {SoverixWordFilterMatch} from '@app/api/soverix_automation/SoverixWordFilterMatcher';
import {rememberSoverixTimeout} from '@app/api/soverix_automation/SoverixWordFilterTimeouts';
import {addSoverixWarning, clearSoverixWarnings} from '@app/api/soverix_automation/SoverixWordFilterWarnings';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {SOVERIX_CASE_ESCALATION_RULE, type SoverixCaseSource} from '@fluxer/constants/src/SoverixCaseConstants';
import type {
	SoverixWordFilterEscalation,
	SoverixWordFilterOutcome,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {ms, seconds} from 'itty-time';

/*
 * What a member gets besides the blocked message. The timeout is the ordinary one of upstream, set by the system
 * account.
 */

const REPEAT_TTL_SECONDS = seconds('1 hour');

/** False when the same message was refused already: a client that sends it again earns no second warning. */
export async function claimSoverixWordFilterMessage(
	guildId: GuildID,
	userId: UserID,
	attempt: string,
	texts: ReadonlyArray<string>,
): Promise<boolean> {
	const hash = createHash('sha256')
		.update(JSON.stringify([attempt, ...texts]))
		.digest('hex');
	return await getKVClient().setnx(`svx:wf:seen:${guildId}:${userId}:${hash}`, '1', REPEAT_TTL_SECONDS);
}

/** Never touches the owner or an administrator, and never shortens a timeout. */
export async function timeOutSoverixMember(
	guildId: GuildID,
	userId: UserID,
	minutes: number,
	reason: SoverixSanctionReason = 'Soverix word filter',
): Promise<'applied' | 'kept' | 'protected' | 'failed'> {
	const guilds = getGuildRepository();
	const [guild, permissions] = await Promise.all([
		guilds.findUnique(guildId),
		getGatewayService().getUserPermissions({guildId, userId}),
	]);
	if (!guild) return 'failed';
	if (guild.ownerId === userId || (permissions & Permissions.ADMINISTRATOR) !== 0n) return 'protected';
	const until = new Date(Date.now() + minutes * ms('1 minute'));
	const change = await withGuildMemberRoleWriteLock(getCacheService(), guildId, userId, async () => {
		const member = await guilds.getMember(guildId, userId);
		if (!member) return 'failed';
		if (member.communicationDisabledUntil && member.communicationDisabledUntil >= until) return 'kept';
		const row = member.toRow();
		return {member, updated: await guilds.upsertMember({...row, communication_disabled_until: until}, row)};
	});
	if (typeof change === 'string') return change;
	const {member, updated} = change;
	await rememberSoverixTimeout(guildId, userId, until);
	try {
		// The timeout is stored. What follows only tells others about it.
		await new GuildMemberEventService(getGatewayService(), getUserCacheService()).dispatchGuildMemberUpdate({
			guildId,
			member: updated,
			requestCache: createRequestCache(),
		});
		const user = guild.membersIndexedAt ? await getUserRepository().findUnique(userId) : null;
		if (user) new GuildMemberSearchIndexService().updateMember(updated, user, {includeDefault: true});
		const audit = new GuildMemberAuditService();
		const auditLog = getGuildAuditLogService();
		await auditLog.record({
			guildId,
			userId: SYSTEM_USER_ID,
			action: AuditLogActionType.MEMBER_UPDATE,
			targetId: userId,
			auditLogReason: reason,
			changes: auditLog.computeChanges(audit.serializeMemberForAudit(member), audit.serializeMemberForAudit(updated)),
		});
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Could not announce a timeout of the word filter');
	}
	return 'applied';
}

/** Whether a timeout of this length would change anything for the member, see timeOutSoverixMember. */
export async function wouldTimeOutSoverixMember(guildId: GuildID, userId: UserID, minutes: number): Promise<boolean> {
	const guilds = getGuildRepository();
	const [guild, member, permissions] = await Promise.all([
		guilds.findUnique(guildId),
		guilds.getMember(guildId, userId),
		getGatewayService().getUserPermissions({guildId, userId}),
	]);
	if (!guild || !member || guild.ownerId === userId || (permissions & Permissions.ADMINISTRATOR) !== 0n) return false;
	const running = member.communicationDisabledUntil?.getTime() ?? 0;
	return running < Date.now() + minutes * ms('1 minute');
}

const CASE_SOURCES: Record<SoverixSanctionReason, SoverixCaseSource> = {
	'Soverix word filter': 'word_filter',
	'Soverix message protection': 'protection',
	'Soverix warnings': 'system',
};

/**
 * Counts one more warning, and times the member out when it is one too many. `id`: the case log finds the warning by
 * it, to take it back. Fills in `outcome`, so what was done is known even when a later step fails.
 */
async function countWarning(
	guildId: GuildID,
	userId: UserID,
	escalation: SoverixWordFilterEscalation,
	reason: SoverixSanctionReason,
	id: string,
	outcome: SoverixWordFilterOutcome,
): Promise<void> {
	outcome.warnings = await addSoverixWarning(guildId, userId, escalation.hours, id);
	if (!escalation.enabled) return;
	outcome.warning_limit = escalation.warnings;
	if (outcome.warnings < escalation.warnings) return;
	outcome.timeout_minutes = escalation.timeout_minutes;
	outcome.timeout = await timeOutSoverixMember(guildId, userId, escalation.timeout_minutes, reason);
	// The next timeout needs new warnings.
	if (outcome.timeout !== 'failed') await clearSoverixWarnings(guildId, userId);
}

const newOutcome = (timeoutMinutes: number | null): SoverixWordFilterOutcome => ({
	warnings: null,
	warning_limit: null,
	timeout: null,
	timeout_minutes: timeoutMinutes,
});

async function recordTimeout(
	guildId: GuildID,
	userId: UserID,
	{timeout, timeout_minutes: minutes}: SoverixWordFilterOutcome,
	about: {source: SoverixCaseSource; rule: string | null; channelId: ChannelID | null},
): Promise<void> {
	if (timeout !== 'applied' || minutes === null) return;
	const until = new Date(Date.now() + minutes * ms('1 minute'));
	await recordSoverixCase({guildId, userId, kind: 'timeout', amount: minutes, until, ...about});
}

/** A warning by hand, whose case exists already. Null when it could not be counted. */
export async function countSoverixManualWarning(
	guildId: GuildID,
	userId: UserID,
	escalation: SoverixWordFilterEscalation,
	id: string,
): Promise<SoverixWordFilterOutcome | null> {
	const outcome = newOutcome(null);
	try {
		await countWarning(guildId, userId, escalation, 'Soverix warnings', id, outcome);
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Could not count a warning of a moderator');
		if (outcome.warnings === null) return null;
		if (outcome.timeout_minutes !== null) outcome.timeout ??= 'failed';
	}
	await recordTimeout(guildId, userId, outcome, {
		source: 'system',
		rule: SOVERIX_CASE_ESCALATION_RULE,
		channelId: null,
	});
	return outcome;
}

/** Null when the rule only blocks. `about`: what the case log says about it. */
export async function applySoverixWordFilterSanction(
	guildId: GuildID,
	userId: UserID,
	{action, timeoutMinutes}: Pick<SoverixWordFilterMatch, 'action' | 'timeoutMinutes'>,
	escalation: SoverixWordFilterEscalation,
	reason: SoverixSanctionReason = 'Soverix word filter',
	about: {rule: string | null; channelId: ChannelID | null} = {rule: null, channelId: null},
): Promise<SoverixWordFilterOutcome | null> {
	if (action !== 'warn' && action !== 'timeout') return null;
	const outcome = newOutcome(action === 'timeout' ? timeoutMinutes : null);
	const warningId = randomUUID();
	try {
		if (action === 'warn') await countWarning(guildId, userId, escalation, reason, warningId, outcome);
		else outcome.timeout = await timeOutSoverixMember(guildId, userId, timeoutMinutes!, reason);
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'A sanction of the word filter failed, the message is blocked');
		if (outcome.timeout_minutes !== null) outcome.timeout ??= 'failed';
	}
	const source = CASE_SOURCES[reason];
	if (outcome.warnings !== null) {
		await recordSoverixCase({guildId, userId, kind: 'warning', source, counts: true, warningId, ...about});
	}
	await recordTimeout(guildId, userId, outcome, {
		source,
		...about,
		rule: action === 'warn' ? SOVERIX_CASE_ESCALATION_RULE : about.rule,
	});
	return outcome;
}
