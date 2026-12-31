// SPDX-License-Identifier: AGPL-3.0-or-later

import {createRoleID, type GuildID, guildIdToRoleId, type RoleID, type UserID} from '@app/api/BrandedTypes';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import {
	getGuildAuditLogService,
	getGuildRepository,
	getInstanceConfigRepository,
} from '@app/api/middleware/ServiceSingletons';
import type {Guild} from '@app/api/models/Guild';
import type {GuildRole} from '@app/api/models/GuildRole';
import {assertSoverixAutomationEnabled} from '@app/api/soverix_automation/SoverixAutomationService';
import {
	autoRoleAcceptDisabledError,
	autoRoleAcceptUnavailableError,
	autoRoleDangerousError,
	autoRoleDisabledError,
	autoRoleForbiddenError,
	autoRoleIncompleteError,
	autoRoleUnavailableError,
} from '@app/api/soverix_automation/SoverixAutoRoleErrors';
import {wakeSoverixAutoRole} from '@app/api/soverix_automation/SoverixAutoRoleHooks';
import {
	soverixAutoRoleRepository as autoRoles,
	SOVERIX_AUTO_ROLE_EVERYONE,
	type SoverixAutoRoleGuildRow,
} from '@app/api/soverix_automation/SoverixAutoRoleRepository';
import {getSoverixRulesSince} from '@app/api/soverix_onboarding/SoverixOnboardingSections';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {guildOffersSelfAssignableRoles} from '@fluxer/constants/src/SelfAssignableRoleRules';
import {isSoverixAutoRoleDangerous, SOVERIX_AUTO_ROLE_AUDIT_KEYS} from '@fluxer/constants/src/SoverixAutoRoleConstants';
import {UnknownGuildError} from '@fluxer/errors/src/domains/guild/UnknownGuildError';
import type {
	SoverixAutoRoleProblem,
	SoverixAutoRoleResponse,
	SoverixAutoRoleSettings,
	SoverixAutoRoleUpdateRequest,
} from '@fluxer/schema/src/domains/guild/SoverixAutoRoleSchemas';

export async function assertSoverixAutoRoleEnabled(): Promise<void> {
	await assertSoverixAutomationEnabled();
	if (!(await autoRoles.isSwitchedOn())) throw autoRoleDisabledError();
}

type StoredSettings = Omit<SoverixAutoRoleSettings, 'accept_rules'>;

export function soverixAutoRoleSettings(row: SoverixAutoRoleGuildRow | null): StoredSettings {
	return {
		enabled: row?.enabled ?? false,
		role_ids: [...(row?.role_ids ?? [])].map(String).sort(),
		delay_minutes: row?.delay_minutes ?? 0,
		accept_role_id: row?.accept_role_id?.toString() ?? null,
	};
}

export async function areSoverixSelfAssignableRolesOn(): Promise<boolean> {
	return (await getInstanceConfigRepository().getSelfAssignableRolesConfig()).enabled;
}

/** The roles every member can pick right now. A section that needs another role may be closed to new members. */
function selfAssignableRoleIds(guild: Guild): ReadonlySet<RoleID> {
	if (!guildOffersSelfAssignableRoles(guild.features)) return new Set();
	const open = guild.selfAssignableRoleSections.filter((section) => section.requiredRoleIds.length === 0);
	return new Set(open.flatMap((section) => section.roles.map(({roleId}) => roleId)));
}

/** What keeps the settings from working. Checked again before every role that is given. */
export function findSoverixAutoRoleProblems(
	settings: StoredSettings,
	guild: Guild,
	roles: ReadonlyArray<GuildRole>,
	selfAssignableOn: boolean,
): Array<SoverixAutoRoleProblem> {
	const byId = new Map(roles.map((role) => [role.id.toString(), role]));
	const everyone = guildIdToRoleId(guild.id).toString();
	const problems: Array<SoverixAutoRoleProblem> = [];
	for (const id of settings.role_ids) {
		const role = byId.get(id);
		if (!role || id === everyone) problems.push({code: 'role_missing', role_id: id});
		else if (role.isManaged) problems.push({code: 'role_managed', role_id: id});
		else if (isSoverixAutoRoleDangerous(role.permissions)) problems.push({code: 'role_dangerous', role_id: id});
	}
	const accept = settings.accept_role_id;
	if (accept !== null) {
		if (!byId.has(accept)) problems.push({code: 'accept_missing', role_id: accept});
		else if (!selfAssignableOn) problems.push({code: 'accept_disabled', role_id: accept});
		else if (!selfAssignableRoleIds(guild).has(createRoleID(BigInt(accept)))) {
			problems.push({code: 'accept_not_self_assignable', role_id: accept});
		}
	}
	return problems;
}

const PROBLEM_ERRORS = {
	role_missing: autoRoleUnavailableError,
	role_managed: autoRoleUnavailableError,
	role_dangerous: autoRoleDangerousError,
	accept_disabled: autoRoleAcceptDisabledError,
	accept_missing: autoRoleAcceptUnavailableError,
	accept_not_self_assignable: autoRoleAcceptUnavailableError,
} as const;

async function loadGuild(
	guildId: GuildID,
): Promise<{guild: Guild; roles: Array<GuildRole>; selfAssignableOn: boolean}> {
	const guilds = getGuildRepository();
	const [guild, roles, selfAssignableOn] = await Promise.all([
		guilds.findUnique(guildId),
		guilds.listRoles(guildId),
		areSoverixSelfAssignableRolesOn(),
	]);
	if (!guild) throw new UnknownGuildError();
	return {guild, roles, selfAssignableOn};
}

async function assertAllowed(guildId: GuildID, userId: UserID, next: SoverixAutoRoleSettings): Promise<void> {
	if (next.enabled && next.role_ids.length === 0) throw autoRoleIncompleteError();
	const {guild, roles, selfAssignableOn} = await loadGuild(guildId);
	const [problem] = findSoverixAutoRoleProblems(next, guild, roles, selfAssignableOn);
	if (problem) throw PROBLEM_ERRORS[problem.code]({role_id: problem.role_id});
	// Then it would wait for itself.
	if (next.accept_role_id !== null && next.role_ids.includes(next.accept_role_id)) {
		throw autoRoleAcceptUnavailableError({role_id: next.accept_role_id});
	}
	if (guild.ownerId === userId) return;
	for (const id of next.role_ids) {
		const roleId = createRoleID(BigInt(id));
		if (!(await getGatewayService().canManageRole({guildId, userId, roleId}))) {
			throw autoRoleForbiddenError({role_id: id});
		}
	}
}

const auditSnapshot = (settings: SoverixAutoRoleSettings): Record<string, unknown> =>
	Object.fromEntries(
		Object.entries(SOVERIX_AUTO_ROLE_AUDIT_KEYS).map(([field, key]) => [
			key,
			settings[field as keyof SoverixAutoRoleSettings],
		]),
	);

/** Call it under the update lock of the guild. */
export async function updateSoverixAutoRole(
	guildId: GuildID,
	userId: UserID,
	request: SoverixAutoRoleUpdateRequest,
): Promise<SoverixAutoRoleGuildRow | null> {
	const row = await autoRoles.getGuild(guildId);
	const neededRules = await autoRoles.needsRules(guildId);
	const previous: SoverixAutoRoleSettings = {...soverixAutoRoleSettings(row), accept_rules: neededRules};
	const updated: SoverixAutoRoleGuildRow = {
		guild_id: guildId,
		enabled: request.enabled,
		role_ids: new Set(request.role_ids.map((id) => createRoleID(id))),
		delay_minutes: request.delay_minutes,
		accept_role_id: request.accept_role_id === null ? null : createRoleID(request.accept_role_id),
		updated_by: userId,
		updated_at: new Date(),
	};
	// A client without the onboarding does not send it.
	const needsRules = request.accept_rules ?? neededRules;
	const next: SoverixAutoRoleSettings = {...soverixAutoRoleSettings(updated), accept_rules: needsRules};
	const same = (a: SoverixAutoRoleSettings, b: SoverixAutoRoleSettings) => JSON.stringify(a) === JSON.stringify(b);
	if (same(previous, next)) return row;
	// Turning it off is always allowed, whatever has become of the roles.
	if (!same({...previous, enabled: false}, next)) await assertAllowed(guildId, userId, next);
	await autoRoles.upsertGuild(updated);
	if (needsRules !== neededRules) await autoRoles.setNeedsRules(guildId, needsRules);
	// Someone may have waited for a condition that is gone now.
	if (next.enabled) await wakeSoverixAutoRole(guildId, SOVERIX_AUTO_ROLE_EVERYONE);
	const auditLog = getGuildAuditLogService();
	await auditLog.record({
		guildId,
		userId,
		action: AuditLogActionType.GUILD_UPDATE,
		targetId: guildId,
		changes: auditLog.computeChanges(auditSnapshot(previous), auditSnapshot(next)),
	});
	return updated;
}

export async function mapSoverixAutoRole(
	guildId: GuildID,
	row: SoverixAutoRoleGuildRow | null,
): Promise<SoverixAutoRoleResponse> {
	const settings = soverixAutoRoleSettings(row);
	const {guild, roles, selfAssignableOn} = await loadGuild(guildId);
	const selectable = selfAssignableRoleIds(guild);
	return {
		...settings,
		accept_rules: await autoRoles.needsRules(guildId),
		rules_available: (await getSoverixRulesSince(guildId)) !== null,
		problems: findSoverixAutoRoleProblems(settings, guild, roles, selfAssignableOn),
		accept_available: selfAssignableOn,
		accept_role_options: selfAssignableOn
			? roles.filter(({id}) => selectable.has(id)).map(({id}) => id.toString())
			: [],
	};
}
