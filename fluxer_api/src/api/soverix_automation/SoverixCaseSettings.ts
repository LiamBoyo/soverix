// SPDX-License-Identifier: AGPL-3.0-or-later

import {createChannelID, type GuildID, guildIdToRoleId, type UserID} from '@app/api/BrandedTypes';
import {getGuildAuditLogService, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import type {Channel} from '@app/api/models/Channel';
import type {GuildRole} from '@app/api/models/GuildRole';
import {findSoverixAutomationChannel} from '@app/api/soverix_automation/SoverixAutomationChannels';
import {
	getSoverixCaseAccess,
	isSoverixGuildOwner,
	lockedSoverixCaseAccess,
	type SoverixGuildAuth,
	withoutDeletedRoles,
} from '@app/api/soverix_automation/SoverixCaseAccess';
import {
	caseRetentionForbiddenError,
	caseRoleForbiddenError,
	caseRoleInvalidError,
} from '@app/api/soverix_automation/SoverixCaseErrors';
import {soverixCaseRepository as caseLog, soverixCaseSettings} from '@app/api/soverix_automation/SoverixCaseRepository';
import {getSoverixProtection} from '@app/api/soverix_automation/SoverixProtectionService';
import {
	assertSoverixLogChannel,
	findSoverixLogProblems,
	getSoverixWordFilter,
	uniqueSoverixIds,
} from '@app/api/soverix_automation/SoverixWordFilterService';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {SOVERIX_CASE_ACCESS_KEYS, SOVERIX_CASE_AUDIT_KEYS} from '@fluxer/constants/src/SoverixCaseConstants';
import type {
	SoverixCaseSettings,
	SoverixCaseSettingsRequest,
	SoverixCaseSettingsResponse,
} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';

/* The settings of a community: whether it collects cases, for how long, and who may see them. */

/** The order of the gateway: of two roles at the same position, the older one is higher. */
const isAbove = (a: GuildRole, b: GuildRole) => a.position > b.position || (a.position === b.position && a.id < b.id);

/** The roles that the user may give access or take it from: those below their highest one. The owner: all of them. */
async function listManageable(
	auth: SoverixGuildAuth,
	guildId: GuildID,
	userId: UserID,
	roles: ReadonlyArray<GuildRole>,
): Promise<Set<string>> {
	const all = roles.filter(({id}) => id !== guildIdToRoleId(guildId));
	if (isSoverixGuildOwner(auth, userId)) return new Set(all.map(({id}) => id.toString()));
	const member = await getGuildRepository().getMember(guildId, userId);
	const own = all.filter(({id}) => member?.roleIds.has(id));
	const [highest] = own.sort((a, b) => (isAbove(a, b) ? -1 : 1));
	if (!highest) return new Set();
	return new Set(all.filter((role) => isAbove(highest, role)).map(({id}) => id.toString()));
}

/** What somebody with only this role can do in a channel, before the other roles. */
function permissionsIn(channel: Channel, guildId: GuildID, role: GuildRole, base: bigint): bigint {
	let permissions = base;
	for (const id of [guildIdToRoleId(guildId), role.id]) {
		const overwrite = channel.permissionOverwrites.get(id);
		if (overwrite) permissions = (permissions & ~overwrite.deny) | overwrite.allow;
	}
	return permissions;
}

async function listLogReaders(
	guildId: GuildID,
	roles: ReadonlyArray<GuildRole>,
	cases: SoverixCaseSettings,
): Promise<SoverixCaseSettingsResponse['log_readers']> {
	const [words, protection] = await Promise.all([getSoverixWordFilter(guildId), getSoverixProtection(guildId)]);
	const ids = new Set(
		[words, protection, cases].flatMap(({enabled, log_channel_id: id}) => (enabled && id ? [id] : [])),
	);
	const channels = await Promise.all(
		[...ids].map((id) => findSoverixAutomationChannel(guildId, createChannelID(BigInt(id)))),
	);
	const everyoneId = guildIdToRoleId(guildId);
	const everyone = roles.find(({id}) => id === everyoneId)?.permissions ?? 0n;
	return roles.flatMap((role) => {
		const base = everyone | role.permissions;
		// An administrator sees the history anyway.
		if (role.id === everyoneId || (base & Permissions.ADMINISTRATOR) !== 0n) return [];
		const auditLog = (base & Permissions.VIEW_AUDIT_LOG) !== 0n;
		const readable = channels.filter(
			(channel): channel is Channel =>
				channel !== null && (permissionsIn(channel, guildId, role, base) & Permissions.VIEW_CHANNEL) !== 0n,
		);
		if (!auditLog && readable.length === 0) return [];
		return [
			{
				role_id: role.id.toString(),
				audit_log: auditLog,
				channel_ids: readable.map(({id}) => id.toString()),
				can_time_out: (base & Permissions.MODERATE_MEMBERS) !== 0n,
			},
		];
	});
}

export async function mapSoverixCaseSettings(
	auth: SoverixGuildAuth,
	guildId: GuildID,
	userId: UserID,
): Promise<SoverixCaseSettingsResponse> {
	const settings = soverixCaseSettings(await caseLog.getGuild(guildId));
	const roles = await getGuildRepository().listRoles(guildId);
	const [readers, manageable, {manage}, warnings] = await Promise.all([
		listLogReaders(guildId, roles, settings),
		listManageable(auth, guildId, userId, roles),
		getSoverixCaseAccess(auth, guildId, userId),
		findSoverixLogProblems(guildId, settings.log_channel_id),
	]);
	const access = withoutDeletedRoles(settings.access, guildId, roles);
	return {
		...settings,
		access,
		locked_access: lockedSoverixCaseAccess(settings.access, access),
		warnings,
		log_readers: readers,
		manageable_role_ids: [...manageable],
		can_shorten: manage,
	};
}

function auditSnapshot({
	enabled,
	retention_days,
	log_channel_id,
	access,
}: SoverixCaseSettings): Record<string, unknown> {
	return {
		[SOVERIX_CASE_AUDIT_KEYS.enabled]: enabled,
		[SOVERIX_CASE_AUDIT_KEYS.retention_days]: retention_days,
		[SOVERIX_CASE_AUDIT_KEYS.log_channel_id]: log_channel_id,
		...Object.fromEntries(SOVERIX_CASE_ACCESS_KEYS.map((key) => [SOVERIX_CASE_AUDIT_KEYS[key], access[key]])),
	};
}

/** Call it under the update lock of the guild, for somebody who can manage it. */
export async function updateSoverixCaseSettings(
	auth: SoverixGuildAuth,
	guildId: GuildID,
	userId: UserID,
	request: SoverixCaseSettingsRequest,
): Promise<void> {
	const stored = soverixCaseSettings(await caseLog.getGuild(guildId));
	const roles = await getGuildRepository().listRoles(guildId);
	const previous = {...stored, access: withoutDeletedRoles(stored.access, guildId, roles)};
	const asked = {
		warn: uniqueSoverixIds(request.access.warn),
		view: uniqueSoverixIds(request.access.view),
		manage: uniqueSoverixIds(request.access.manage),
	};
	const {reset_access: resetKeys, log_channel_id: logChannelId, ...settings} = request;
	const next = {
		...settings,
		log_channel_id: logChannelId === undefined ? stored.log_channel_id : (logChannelId?.toString() ?? null),
		access: withoutDeletedRoles(asked, guildId, roles),
	};
	await assertSoverixLogChannel(guildId, userId, stored, next);
	const locked = lockedSoverixCaseAccess(stored.access, previous.access);
	const manageable = await listManageable(auth, guildId, userId, roles);
	for (const key of SOVERIX_CASE_ACCESS_KEYS) {
		// One that was deleted since the page was opened just falls out.
		const invalid = asked[key].find((id) => !next.access[key].includes(id) && !stored.access[key].includes(id));
		if (invalid) throw caseRoleInvalidError({role_id: invalid});
		const [before, after] = [previous.access[key], next.access[key]];
		const changed = [...after.filter((id) => !before.includes(id)), ...before.filter((id) => !after.includes(id))];
		const forbidden = changed.find((id) => !manageable.has(id));
		if (forbidden) throw caseRoleForbiddenError({role_id: forbidden});
	}
	// What is written. A row that is empty because of deleted roles keeps their ids and stays closed, whatever else is
	// saved. It only opens for the default when somebody asks for that, or gets new roles.
	const kept = {...next.access};
	for (const key of SOVERIX_CASE_ACCESS_KEYS) {
		if (next.access[key].length > 0) continue;
		if (locked.includes(key) ? !resetKeys.includes(key) : asked[key].length > 0) kept[key] = stored.access[key];
	}
	const written = {...next, access: kept};
	const before = {...previous, access: {...previous.access}};
	for (const key of locked) before.access[key] = stored.access[key];
	if (next.retention_days < previous.retention_days && !(await getSoverixCaseAccess(auth, guildId, userId)).manage) {
		throw caseRetentionForbiddenError();
	}
	const auditLog = getGuildAuditLogService();
	const changes = auditLog.computeChanges(auditSnapshot(before), auditSnapshot(written));
	if (changes.length === 0) return;
	await caseLog.saveGuild(guildId, userId, written);
	await auditLog.record({guildId, userId, action: AuditLogActionType.GUILD_UPDATE, targetId: guildId, changes});
}
