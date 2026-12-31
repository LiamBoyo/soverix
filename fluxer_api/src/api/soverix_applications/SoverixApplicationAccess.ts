// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {
	soverixApplicationRepository as applications,
	readSoverixReviewers,
	type SoverixApplicationGuildRow,
	type SoverixApplicationRow,
	type SoverixReviewers,
} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {isSoverixGuildOwner, type SoverixGuildAuth} from '@app/api/soverix_automation/SoverixCaseAccess';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {MissingPermissionsError} from '@fluxer/errors/src/domains/core/MissingPermissionsError';
import type {SoverixApplicationReaders} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';

/*
 * Who reads the applications of a community: the owner, administrators, and the roles and members they chose. It is no
 * permission bit. Reviewers see every open application, and of the closed ones those that were decided since they were
 * chosen: what people wrote about themselves was meant for the readers of that time.
 */

export interface SoverixReviewAccess {
	/** null: they see everything. */
	since: Date | null;
}

export async function isSoverixGuildAdministrator(auth: SoverixGuildAuth, userId: UserID): Promise<boolean> {
	return isSoverixGuildOwner(auth, userId) || ((await auth.getMyPermissions()) & Permissions.ADMINISTRATOR) !== 0n;
}

/** null: they may not read any. */
export async function getSoverixReviewAccess(
	auth: SoverixGuildAuth,
	row: SoverixApplicationGuildRow | null,
	guildId: GuildID,
	userId: UserID,
): Promise<SoverixReviewAccess | null> {
	if (await isSoverixGuildAdministrator(auth, userId)) return {since: null};
	const {roles, users} = readSoverixReviewers(row);
	const member = await getGuildRepository().getMember(guildId, userId);
	if (!member) return null;
	const joinedAt = member.joinedAt.getTime();
	const since: Array<number> = [];
	const chosen = users.find(({id}) => id === userId.toString());
	// Whoever was chosen, left and came back is not chosen any more.
	if (chosen && Date.parse(chosen.added_at) >= joinedAt) since.push(Date.parse(chosen.added_at));
	const own = new Set([...member.roleIds].map(String));
	const held = roles.filter(({id}) => own.has(id));
	if (held.length > 0) {
		const gained = await applications.listReviewerRoles(guildId, userId);
		for (const {id, added_at} of held) {
			since.push(Math.max(Date.parse(added_at), gained.get(id)?.getTime() ?? 0, joinedAt));
		}
	}
	return since.length > 0 ? {since: new Date(Math.min(...since))} : null;
}

export async function requireSoverixReviewAccess(
	auth: SoverixGuildAuth,
	guildId: GuildID,
	userId: UserID,
): Promise<SoverixReviewAccess> {
	const access = await getSoverixReviewAccess(auth, await applications.getGuild(guildId), guildId, userId);
	if (!access) throw new MissingPermissionsError();
	// As with the case log: a role is no way around the two-factor authentication a community asks for.
	auth.enforceGuildMfa(Permissions.KICK_MEMBERS);
	return access;
}

export const canSeeSoverixApplication = (
	{since}: SoverixReviewAccess,
	{status, changed_at: changedAt}: SoverixApplicationRow,
): boolean => status === 'open' || since === null || changedAt >= since;

/** Without roles that were deleted and members who left. */
export async function listSoverixReviewers(guildId: GuildID, reviewers: SoverixReviewers) {
	const guilds = getGuildRepository();
	const roles = new Map((await guilds.listRoles(guildId)).map((role) => [role.id.toString(), role]));
	roles.delete(guildId.toString());
	const members = await Promise.all(
		reviewers.users.map(async (entry) => {
			const member = await guilds.getMember(guildId, BigInt(entry.id) as UserID);
			return member && Date.parse(entry.added_at) >= member.joinedAt.getTime() ? entry : null;
		}),
	);
	return {
		roles: reviewers.roles.flatMap((entry) => {
			const role = roles.get(entry.id);
			return role ? [{entry, role}] : [];
		}),
		users: members.filter((entry) => entry !== null),
	};
}

/** What applicants learn about it. Never who the people are. */
export async function describeSoverixReaders(
	guildId: GuildID,
	row: SoverixApplicationGuildRow | null,
): Promise<SoverixApplicationReaders> {
	const {roles, users} = await listSoverixReviewers(guildId, readSoverixReviewers(row));
	return {role_names: roles.map(({role}) => role.name), user_count: users.length};
}
