// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import type {GuildMember} from '@app/api/models/GuildMember';
import type {User} from '@app/api/models/User';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {onSoverixAutoRoleMemberJoined} from '@app/api/soverix_automation/SoverixAutoRoleHooks';
import {soverixAutoRoleRepository as autoRoles} from '@app/api/soverix_automation/SoverixAutoRoleRepository';
import {soverixCaseRepository as caseLog} from '@app/api/soverix_automation/SoverixCaseRepository';
import {soverixProtectionRepository as protections} from '@app/api/soverix_automation/SoverixProtectionRepository';
import {soverixWordFilterRepository as wordFilters} from '@app/api/soverix_automation/SoverixWordFilterRepository';
import {startSoverixOnboarding, wasSoverixMemberUnwelcomed} from '@app/api/soverix_onboarding/SoverixOnboardingHooks';
import {onSoverixHomeMemberJoined} from '@app/api/soverix_server_home/SoverixServerHomeHooks';
import {GuildFeatures} from '@fluxer/constants/src/GuildConstants';
import type {SoverixAutomationModule} from '@fluxer/constants/src/SoverixAutomationConstants';

/*
 * Called from upstream code (GuildMemberOperationsService). They only write a queue entry, the worker sends the
 * messages (SoverixAutomationSender). A failure never breaks the join or the leave.
 */

const LEAVE_LOOKUP_LIMIT = 1000;

async function isModuleOn(guildId: GuildID, module: SoverixAutomationModule): Promise<boolean> {
	return (await automation.getGuild(guildId))?.[`${module}_enabled`] === true && (await automation.isEnabled());
}

async function enqueue(module: SoverixAutomationModule, member: GuildMember): Promise<void> {
	const {getSnowflakeService} = await import('@app/api/middleware/ServiceRegistry');
	await automation.enqueue({
		guild_id: member.guildId,
		entry_id: await getSnowflakeService().generate(),
		kind: module,
		user_id: member.userId,
		joined_at: member.joinedAt,
	});
}

function logFailure(error: unknown, guildId: GuildID, userId: UserID, message: string): void {
	Logger.error({error, guildId: guildId.toString(), userId: userId.toString()}, message);
}

/** A user or a bot became a member, and upstream would announce it too (not a bulk add by staff). */
export async function onSoverixAutomationMemberJoined(member: GuildMember, user: User): Promise<void> {
	if (user.isBot) return;
	await onSoverixAutoRoleMemberJoined(member);
	let waits: Awaited<ReturnType<typeof startSoverixOnboarding>> = null;
	try {
		waits = await startSoverixOnboarding(member);
	} catch (error) {
		logFailure(error, member.guildId, member.userId, 'Failed to start an onboarding');
	}
	if (waits !== 'rules') await onSoverixHomeMemberJoined(member);
	if (waits === null) await queueSoverixWelcome(member);
}

/** At the join, or at the end of the onboarding. */
export async function queueSoverixWelcome(member: GuildMember): Promise<void> {
	try {
		if (await isModuleOn(member.guildId, 'welcome')) await enqueue('welcome', member);
	} catch (error) {
		logFailure(error, member.guildId, member.userId, 'Failed to queue a welcome message');
	}
}

/** A member left on their own. Kicks, bans and account deletions do not come here. */
export async function onSoverixAutomationMemberLeft(member: GuildMember | null, user: User | null): Promise<void> {
	if (!member || !user || user.isBot) return;
	const {guildId, userId} = member;
	try {
		if (!(await isModuleOn(guildId, 'goodbye'))) return;
		// Nobody says goodbye to someone who was never welcomed.
		if (await wasSoverixMemberUnwelcomed(guildId, userId)) return;
		const queue = await automation.listQueue(guildId, LEAVE_LOOKUP_LIMIT);
		const unwelcomed = queue.filter((entry) => entry.kind === 'welcome' && entry.user_id === userId);
		if (unwelcomed.length > 0) {
			await Promise.all(unwelcomed.map((entry) => automation.removeFromQueue(entry)));
			return;
		}
		const {getGuildRepository} = await import('@app/api/middleware/ServiceSingletons');
		const guild = await getGuildRepository().findUnique(guildId);
		if (!guild || guild.features.has(GuildFeatures.RAID_DETECTED)) return;
		await enqueue('goodbye', member);
	} catch (error) {
		logFailure(error, guildId, userId, 'Failed to queue a goodbye message');
	}
}

/** The guild is gone for good. */
export async function onSoverixAutomationGuildDeleted(guildId: GuildID): Promise<void> {
	try {
		await automation.deleteGuild(guildId);
		await automation.clearQueue(guildId);
		await wordFilters.delete(guildId);
		await protections.delete(guildId);
		await autoRoles.deleteGuild(guildId);
		await caseLog.markGuildDeleted(guildId);
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Failed to clear the automation of a deleted guild');
	}
}
