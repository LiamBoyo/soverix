// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, RoleID, UserID} from '@app/api/BrandedTypes';
import type {GuildMemberRow} from '@app/api/database/types/GuildTypes';
import {Logger} from '@app/api/Logger';
import type {GuildMember} from '@app/api/models/GuildMember';
import {onSoverixReviewerRolesGained} from '@app/api/soverix_applications/SoverixApplicationHooks';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {soverixAutoRoleRepository as autoRoles} from '@app/api/soverix_automation/SoverixAutoRoleRepository';
import {onSoverixOnboardingEmailVerified} from '@app/api/soverix_onboarding/SoverixOnboardingHooks';

/*
 * Called from upstream code. They only note who waits and when to look at them (SoverixAutoRoleWorker gives the
 * roles). This is why nobody has to be asked again and again: picking the accept role, the end of a timeout and a
 * verified email all wake the member up here. A failure never breaks the change itself.
 */

export async function wakeSoverixAutoRole(guildId: GuildID, userId: UserID): Promise<void> {
	await autoRoles.schedule(guildId, userId, Date.now());
}

async function guarded(guildId: GuildID | null, userId: UserID, run: () => Promise<void>): Promise<void> {
	try {
		await run();
	} catch (error) {
		Logger.error(
			{error, guildId: guildId?.toString(), userId: userId.toString()},
			'Failed to follow a member for the automatic roles',
		);
	}
}

/** Called for users only, not for bots. */
export async function onSoverixAutoRoleMemberJoined({guildId, userId, joinedAt}: GuildMember): Promise<void> {
	await guarded(guildId, userId, async () => {
		if ((await autoRoles.getGuild(guildId))?.enabled !== true) return;
		if (!(await autoRoles.isSwitchedOn()) || !(await automation.isEnabled())) return;
		await autoRoles.upsertMember({guild_id: guildId, user_id: userId, joined_at: joinedAt, declined_role_ids: null});
		await wakeSoverixAutoRole(guildId, userId);
	});
}

/** Left, kicked, banned or deleted. */
export async function onSoverixAutoRoleMemberRemoved(guildId: GuildID, userId: UserID): Promise<void> {
	await guarded(guildId, userId, () => autoRoles.deleteMember(guildId, userId));
}

const without = (roles: ReadonlySet<RoleID> | null | undefined, others: ReadonlySet<RoleID> | null | undefined) =>
	[...(roles ?? [])].filter((id) => !others?.has(id));

/** Every change of a member goes through here, also the ones made by moderators and by the system. */
export async function onSoverixAutoRoleMemberChanged(
	next: GuildMemberRow,
	previous: GuildMemberRow | null | undefined,
): Promise<void> {
	if (!previous) return;
	const added = without(next.role_ids, previous.role_ids);
	const removed = without(previous.role_ids, next.role_ids);
	const timeoutEnded = previous.communication_disabled_until != null && next.communication_disabled_until == null;
	if (added.length === 0 && removed.length === 0 && !timeoutEnded) return;
	const {guild_id: guildId, user_id: userId} = next;
	if (added.length > 0) await onSoverixReviewerRolesGained(guildId, userId, added);
	await guarded(guildId, userId, async () => {
		const settings = await autoRoles.getGuild(guildId);
		if (!settings) return;
		const declined = removed.filter((id) => settings.role_ids?.has(id));
		const accepted = settings.accept_role_id !== null && added.includes(settings.accept_role_id);
		if (declined.length === 0 && !accepted && !timeoutEnded) return;
		const waiting = await autoRoles.getMember(guildId, userId);
		if (!waiting) return;
		if (declined.length > 0) {
			await autoRoles.upsertMember({
				...waiting,
				declined_role_ids: new Set([...(waiting.declined_role_ids ?? []), ...declined]),
			});
		}
		if (accepted || timeoutEnded) await wakeSoverixAutoRole(guildId, userId);
	});
}

/** The verification level of a community may have waited for this. */
export async function onSoverixAutoRoleEmailVerified(userId: UserID): Promise<void> {
	await onSoverixOnboardingEmailVerified(userId);
	await guarded(null, userId, async () => {
		if (!(await autoRoles.isSwitchedOn())) return;
		const {getGuildRepository} = await import('@app/api/middleware/ServiceSingletons');
		for (const {id} of await getGuildRepository().listUserGuilds(userId)) {
			if (await autoRoles.getMember(id, userId)) await wakeSoverixAutoRole(id, userId);
		}
	});
}
