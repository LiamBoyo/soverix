// SPDX-License-Identifier: AGPL-3.0-or-later

import {createHash, randomUUID} from 'node:crypto';
import type {GuildID, UserID} from '@app/api/BrandedTypes';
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
import type {SoverixWordFilterMatch} from '@app/api/soverix_automation/SoverixWordFilterMatcher';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import type {
	SoverixWordFilterEscalation,
	SoverixWordFilterOutcome,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {ms, seconds} from 'itty-time';

/*
 * What a member gets besides the blocked message. Warnings live only in Valkey and end with their window. They hold
 * no text. The timeout is the ordinary one of upstream, set by the system account.
 */

const REPEAT_TTL_SECONDS = seconds('1 hour');
const AUDIT_REASON = 'Soverix word filter';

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

const warningsKey = (guildId: GuildID, userId: UserID) => `svx:wf:warn:${guildId}:${userId}`;

/** Returns the warnings of the last `hours` hours, with this one. */
async function addWarning(guildId: GuildID, userId: UserID, hours: number): Promise<number> {
	const kv = getKVClient();
	const key = warningsKey(guildId, userId);
	const now = Date.now();
	const ended = await kv.zrangebyscore(key, '-inf', now - hours * ms('1 hour'));
	if (ended.length > 0) await kv.zrem(key, ...ended);
	await kv.zadd(key, now, randomUUID());
	await kv.expire(key, hours * seconds('1 hour'));
	return await kv.zcard(key);
}

/** Never touches the owner or an administrator, and never shortens a timeout. */
export async function timeOutSoverixMember(
	guildId: GuildID,
	userId: UserID,
	minutes: number,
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
			auditLogReason: AUDIT_REASON,
			changes: auditLog.computeChanges(audit.serializeMemberForAudit(member), audit.serializeMemberForAudit(updated)),
		});
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Could not announce a timeout of the word filter');
	}
	return 'applied';
}

/** Null when the rule only blocks. */
export async function applySoverixWordFilterSanction(
	guildId: GuildID,
	userId: UserID,
	{action, timeoutMinutes}: Pick<SoverixWordFilterMatch, 'action' | 'timeoutMinutes'>,
	escalation: SoverixWordFilterEscalation,
): Promise<SoverixWordFilterOutcome | null> {
	const outcome: SoverixWordFilterOutcome = {
		warnings: null,
		warning_limit: null,
		timeout: null,
		timeout_minutes: action === 'timeout' ? timeoutMinutes : null,
	};
	if (action !== 'warn' && action !== 'timeout') return null;
	try {
		if (action === 'warn') {
			outcome.warnings = await addWarning(guildId, userId, escalation.hours);
			if (!escalation.enabled) return outcome;
			outcome.warning_limit = escalation.warnings;
			if (outcome.warnings < escalation.warnings) return outcome;
			outcome.timeout_minutes = escalation.timeout_minutes;
		}
		outcome.timeout = await timeOutSoverixMember(guildId, userId, outcome.timeout_minutes!);
		// The next timeout needs new warnings.
		if (action === 'warn' && outcome.timeout !== 'failed') await getKVClient().del(warningsKey(guildId, userId));
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'A sanction of the word filter failed, the message is blocked');
		if (outcome.timeout_minutes !== null) outcome.timeout ??= 'failed';
	}
	return outcome;
}
