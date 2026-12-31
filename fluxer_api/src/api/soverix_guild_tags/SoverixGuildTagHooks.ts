// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import {
	onSoverixApplicationGuildDeleted,
	onSoverixReviewerRemoved,
} from '@app/api/soverix_applications/SoverixApplicationHooks';
import {onSoverixAutomationGuildDeleted} from '@app/api/soverix_automation/SoverixAutomationHooks';
import {onSoverixAutoRoleMemberRemoved} from '@app/api/soverix_automation/SoverixAutoRoleHooks';
import {soverixGuildTagRepository as tags} from '@app/api/soverix_guild_tags/SoverixGuildTagRepository';
import type {SoverixGuildTagSyncPayload} from '@app/api/soverix_guild_tags/SoverixGuildTagSync';
import {
	onSoverixOnboardingGuildDeleted,
	onSoverixOnboardingMemberRemoved,
} from '@app/api/soverix_onboarding/SoverixOnboardingHooks';
import {
	onSoverixHomeGuildDeleted,
	onSoverixHomeMemberRemoved,
} from '@app/api/soverix_server_home/SoverixServerHomeHooks';

/*
 * Called from upstream code (GuildRepository). Keep the imports light: the sync itself runs in the worker.
 * No jobKey on purpose: a job dropped as a duplicate could miss the newest state.
 */

export async function enqueueSoverixGuildTagSync(payload: SoverixGuildTagSyncPayload): Promise<void> {
	const {getWorkerService} = await import('@app/api/middleware/ServiceRegistry');
	await getWorkerService().addJob('soverixGuildTagSync', payload);
}

/** A member left, was kicked or was banned. Never fails the removal itself. */
export async function onSoverixGuildMemberRemoved(guildId: GuildID, userId: UserID): Promise<void> {
	await onSoverixAutoRoleMemberRemoved(guildId, userId);
	await onSoverixHomeMemberRemoved(guildId, userId);
	await onSoverixOnboardingMemberRemoved(guildId, userId);
	await onSoverixReviewerRemoved(guildId, userId);
	try {
		const selection = await tags.getSelection(userId);
		if (selection?.guild_id !== guildId) return;
		// Enqueue first: if the second step is lost, the job still sees that the membership is gone.
		await enqueueSoverixGuildTagSync({userId: userId.toString()});
		await tags.clearSelection(userId, guildId);
	} catch (error) {
		Logger.error({error, guildId: guildId.toString(), userId: userId.toString()}, 'Failed to clear a guild tag');
	}
}

/** The guild is gone for good. The wearer rows stay until the job has cleared every wearer. */
export async function onSoverixGuildDeleted(guildId: GuildID): Promise<void> {
	await onSoverixAutomationGuildDeleted(guildId);
	await onSoverixHomeGuildDeleted(guildId);
	await onSoverixOnboardingGuildDeleted(guildId);
	await onSoverixApplicationGuildDeleted(guildId);
	try {
		if (!(await tags.getTag(guildId))) return;
		await enqueueSoverixGuildTagSync({guildId: guildId.toString()});
		await tags.deleteTag(guildId);
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Failed to clear the tag of a deleted guild');
	}
}
