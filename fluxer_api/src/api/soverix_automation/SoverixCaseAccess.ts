// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import type {getGuildAuth} from '@app/api/guild/services/GuildMfaEnforcement';
import {getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import type {GuildRole} from '@app/api/models/GuildRole';
import {caseTargetForbiddenError} from '@app/api/soverix_automation/SoverixCaseErrors';
import {soverixCaseRepository as caseLog, soverixCaseSettings} from '@app/api/soverix_automation/SoverixCaseRepository';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {SOVERIX_CASE_ACCESS_KEYS, type SoverixCaseAccessKey} from '@fluxer/constants/src/SoverixCaseConstants';
import {MissingPermissionsError} from '@fluxer/errors/src/domains/core/MissingPermissionsError';
import type {SoverixCaseSettings} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';

/*
 * Who may warn, see the history, and reset or void. The communities choose roles for this, it is no permission bit. It
 * also decides about the active warnings of the filters, whether the case log is on or not: a choice that was made
 * once must not open up because of a switch.
 */

export type SoverixGuildAuth = Awaited<ReturnType<typeof getGuildAuth>>;
export type SoverixCaseAccess = Record<SoverixCaseAccessKey, boolean>;

/** Deleted roles fall out. @everyone can never be one of them. */
export function withoutDeletedRoles(
	access: SoverixCaseSettings['access'],
	guildId: GuildID,
	roles: ReadonlyArray<GuildRole>,
): SoverixCaseSettings['access'] {
	const known = new Set(roles.map(({id}) => id.toString()));
	known.delete(guildId.toString());
	const keep = (key: SoverixCaseAccessKey) => access[key].filter((id) => known.has(id));
	return {warn: keep('warn'), view: keep('view'), manage: keep('manage')};
}

/**
 * The rows whose roles were all deleted. Their ids stay stored, that is how they differ from a row that was never set or
 * that somebody emptied. Only the owner and administrators get in until somebody sets the row again.
 */
export const lockedSoverixCaseAccess = (
	stored: SoverixCaseSettings['access'],
	existing: SoverixCaseSettings['access'],
): Array<SoverixCaseAccessKey> =>
	SOVERIX_CASE_ACCESS_KEYS.filter((key) => stored[key].length > 0 && existing[key].length === 0);

export const isSoverixGuildOwner = ({guildData}: SoverixGuildAuth, userId: UserID) =>
	guildData.owner_id === userId.toString();

export async function getSoverixCaseAccess(
	auth: SoverixGuildAuth,
	guildId: GuildID,
	userId: UserID,
): Promise<SoverixCaseAccess> {
	const permissions = await auth.getMyPermissions();
	if (isSoverixGuildOwner(auth, userId) || (permissions & Permissions.ADMINISTRATOR) !== 0n) {
		return {warn: true, view: true, manage: true};
	}
	const {access: chosen} = soverixCaseSettings(await caseLog.getGuild(guildId));
	const fallback = (permissions & Permissions.MODERATE_MEMBERS) !== 0n;
	if (SOVERIX_CASE_ACCESS_KEYS.every((key) => chosen[key].length === 0)) {
		return {warn: fallback, view: fallback, manage: fallback};
	}
	const [roles, member] = await Promise.all([
		getGuildRepository().listRoles(guildId),
		getGuildRepository().getMember(guildId, userId),
	]);
	const access = withoutDeletedRoles(chosen, guildId, roles);
	const own = new Set([...(member?.roleIds ?? [])].map(String));
	// By what is stored: a row that lost all its roles stays closed.
	const has = (key: SoverixCaseAccessKey) =>
		chosen[key].length === 0 ? fallback : access[key].some((id) => own.has(id));
	const manage = has('manage');
	return {warn: manage || has('warn'), view: manage || has('view'), manage};
}

export async function requireSoverixCaseAccess(
	auth: SoverixGuildAuth,
	guildId: GuildID,
	userId: UserID,
	key: SoverixCaseAccessKey,
): Promise<SoverixCaseAccess> {
	const access = await getSoverixCaseAccess(auth, guildId, userId);
	if (!access[key]) throw new MissingPermissionsError();
	// A community can ask its moderators for two-factor authentication. A role is no way around that.
	auth.enforceGuildMfa(Permissions.MODERATE_MEMBERS);
	return access;
}

/** The order of upstream timeouts. Who left the community is below everyone. Nobody handles their own cases. */
export async function isBelowInSoverixCases(
	auth: SoverixGuildAuth,
	guildId: GuildID,
	userId: UserID,
	targetId: UserID,
): Promise<boolean> {
	if (targetId === userId) return false;
	if (isSoverixGuildOwner(auth, userId)) return true;
	if (!(await getGuildRepository().getMember(guildId, targetId))) return true;
	return await auth.checkTargetMember(targetId).then(
		() => true,
		(error) => {
			if (error instanceof MissingPermissionsError) return false;
			throw error;
		},
	);
}

export async function assertBelowInSoverixCases(
	auth: SoverixGuildAuth,
	guildId: GuildID,
	userId: UserID,
	targetId: UserID,
): Promise<void> {
	if (!(await isBelowInSoverixCases(auth, guildId, userId, targetId))) throw caseTargetForbiddenError();
}
