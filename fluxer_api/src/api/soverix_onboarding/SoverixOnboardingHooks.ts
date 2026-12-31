// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import type {GuildMember} from '@app/api/models/GuildMember';
import {assertSoverixApplicationApproved} from '@app/api/soverix_applications/SoverixApplicationGate';
import {isSoverixRulesPendingIn} from '@app/api/soverix_onboarding/SoverixOnboardingGate';
import {removeSoverixOnboardingImage} from '@app/api/soverix_onboarding/SoverixOnboardingImage';
import {
	soverixOnboardingRepository as onboarding,
	readSoverixWaitingRoles,
} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';
import {
	hasSoverixOnboarding,
	hasSoverixRules,
	readSoverixOnboardingSections,
} from '@app/api/soverix_onboarding/SoverixOnboardingSections';
import type {JoinSourceType} from '@fluxer/constants/src/GuildConstants';
import {
	SOVERIX_ONBOARDING_WELCOME_FALLBACK_MS,
	type SoverixOnboardingSectionType,
} from '@fluxer/constants/src/SoverixOnboardingConstants';
import {seconds} from 'itty-time';

/* Called from upstream code, and from the hooks of the automation and the guild tags. Keep the imports light. */

const isAfterRules = (type: SoverixOnboardingSectionType) => type === 'roles' || type === 'channels';

/**
 * Somebody is about to become a member. The row has to exist before the membership does: otherwise there would be a
 * moment to write without having accepted the rules. For the same reason a failure here fails the join.
 */
export async function beforeSoverixMemberJoins(params: {
	guildId: GuildID;
	userId: UserID;
	isBot: boolean;
	/** false: staff adds people in bulk. */
	announced: boolean;
	/** Not the user: staff adds them. */
	addedBy: UserID;
	/** Also when staff adds itself. */
	byStaff: boolean;
	source: JoinSourceType;
	inviteCode: string | null;
}): Promise<void> {
	const {guildId, userId, isBot, announced, addedBy} = params;
	// First of all: without an application there is no membership.
	const application = await assertSoverixApplicationApproved(params);
	const asked = !isBot && announced && addedBy === userId;
	const guild = asked ? await onboarding.getGuild(guildId) : null;
	// Whoever accepted the rules with an application goes on after them. Without anything there, it is over.
	const accepted = application?.rules_version != null && application.rules_accepted_at !== null ? application : null;
	const next =
		accepted && readSoverixOnboardingSections(guild).find(({type, enabled}) => enabled && isAfterRules(type));
	if (hasSoverixOnboarding(guild) && (!accepted || next) && (await onboarding.isEnabled())) {
		await onboarding.startMember(guildId, userId);
		const row = accepted && (await onboarding.getMember(guildId, userId));
		if (row && next) {
			await onboarding.updateMember(row, {
				step: next.type,
				rules_version: accepted.rules_version,
				rules_accepted_at: accepted.rules_accepted_at,
			});
		}
	} else if (await onboarding.getMember(guildId, userId)) {
		// Left behind by a join that failed. It would hold them back.
		await onboarding.deleteMember(guildId, userId);
	}
}

/**
 * What waits until a new member is through. 'rules': everything that shows them to others. 'welcome': only the welcome
 * message. null: nothing, there is no onboarding.
 */
export async function startSoverixOnboarding({guildId, userId}: GuildMember): Promise<'rules' | 'welcome' | null> {
	const row = await onboarding.getMember(guildId, userId);
	if (!row) return null;
	const guild = await onboarding.getGuild(guildId);
	const pending = isSoverixRulesPendingIn(row, guild && hasSoverixRules(guild) ? guild.rules_since : null);
	// With rules the time starts when they are accepted.
	if (!pending) await onboarding.due.schedule(guildId, userId, Date.now() + SOVERIX_ONBOARDING_WELCOME_FALLBACK_MS);
	return pending ? 'rules' : 'welcome';
}

const unwelcomedKey = (guildId: GuildID, userId: UserID) => `svx:onb:unwelcomed:${guildId}:${userId}`;
const UNWELCOMED_TTL_SECONDS = seconds('5 minutes');

/** Left, kicked, banned or deleted. Never fails the removal itself. */
export async function onSoverixOnboardingMemberRemoved(guildId: GuildID, userId: UserID): Promise<void> {
	try {
		const row = await onboarding.getMember(guildId, userId);
		if (!row) return;
		await onboarding.deleteMember(guildId, userId);
		if (row.welcomed) return;
		const {getKVClient} = await import('@app/api/middleware/ServiceRegistry');
		await getKVClient().setex(unwelcomedKey(guildId, userId), UNWELCOMED_TTL_SECONDS, '1');
	} catch (error) {
		Logger.error({error, guildId: guildId.toString(), userId: userId.toString()}, 'Failed to end an onboarding');
	}
}

/** Whether somebody who has just left was never welcomed. Upstream tells about it after the removal. */
export async function wasSoverixMemberUnwelcomed(guildId: GuildID, userId: UserID): Promise<boolean> {
	const {getKVClient} = await import('@app/api/middleware/ServiceRegistry');
	return (await getKVClient().getdel(unwelcomedKey(guildId, userId))) !== null;
}

/** The verification level of a community may have waited for this. */
export async function onSoverixOnboardingEmailVerified(userId: UserID): Promise<void> {
	try {
		if (!(await onboarding.isEnabled())) return;
		const {getGuildRepository} = await import('@app/api/middleware/ServiceSingletons');
		for (const {id} of await getGuildRepository().listUserGuilds(userId)) {
			const row = await onboarding.getMember(id, userId);
			if (row && readSoverixWaitingRoles(row).length > 0) await onboarding.due.schedule(id, userId, Date.now());
		}
	} catch (error) {
		Logger.error({error, userId: userId.toString()}, 'Failed to follow a verified email for the onboarding');
	}
}

/** The guild is gone for good. */
export async function onSoverixOnboardingGuildDeleted(guildId: GuildID): Promise<void> {
	try {
		await removeSoverixOnboardingImage(guildId, 'soverix_onboarding_guild_deleted');
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Failed to remove the onboarding image of a deleted guild');
	}
	try {
		await onboarding.deleteGuild(guildId);
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Failed to clear the onboarding of a deleted guild');
	}
}

/** Account deletion, after the user has left every community. The removal above never fails, so here it is made sure. */
export async function deleteSoverixOnboardingData(userId: UserID, guildIds: ReadonlyArray<GuildID>): Promise<void> {
	for (const guildId of guildIds) await onboarding.deleteMember(guildId, userId);
}
