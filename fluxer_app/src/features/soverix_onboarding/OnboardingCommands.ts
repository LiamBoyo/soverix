// SPDX-License-Identifier: AGPL-3.0-or-later

import Guilds from '@app/features/guild/state/Guilds';
import * as NavigationCommands from '@app/features/navigation/commands/NavigationCommands';
import Navigation from '@app/features/navigation/state/Navigation';
import SessionManager from '@app/features/platform/state/AuthSession';
import {Logger} from '@app/features/platform/utils/AppLogger';
import {OnboardingApi} from '@app/features/soverix_onboarding/OnboardingApi';
import {onboardingText} from '@app/features/soverix_onboarding/OnboardingMessages';
import Onboardings from '@app/features/soverix_onboarding/Onboardings';
import Modal from '@app/features/ui/state/Modal';
import {reaction} from 'mobx';

const logger = new Logger('OnboardingCommands');
/** A new member does not wait longer than this: the community opens instead, and the window opens later. */
const DECISION_TIMEOUT_MS = 3_000;

/** The communities whose window has opened since the client was started: by itself it opens only once. */
const opened = new Set<string>();
const keyOf = (guildId: string) => `${SessionManager.userId}:${guildId}`;

/** The steps for whoever has not finished them, otherwise the rules and the roles. */
export async function openOnboarding(guildId: string): Promise<void> {
	opened.add(keyOf(guildId));
	const {openOnboardingModal} = await import('@app/features/soverix_onboarding/OnboardingModal');
	openOnboardingModal(guildId);
}

/** For the menu of the community. null: there is nothing to open. */
export function onboardingMenuLabel(guildId: string): string | null {
	const entry = Onboardings.get(guildId);
	if (!entry?.has_rules && !entry?.has_roles) return null;
	if (!entry.has_roles) return onboardingText('menuRules');
	return onboardingText(entry.has_rules ? 'menuBoth' : 'menuRoles');
}

/** For upstream code: true when the user has to accept the rules first. Then the window with them opens. */
export function openPendingRules(guildId: string | null | undefined): boolean {
	if (!guildId || !Onboardings.isRulesPending(guildId)) return false;
	void openOnboarding(guildId);
	return true;
}

/**
 * Call it after somebody became a member. When there is something for them to go through, the community opens with the
 * window over it (true). `channelId`: where the invite leads, it opens at the end.
 */
export async function openOnboardingAfterJoin(
	guildId: string,
	channelId: string | null | undefined,
	mode: 'push' | 'replace',
): Promise<boolean> {
	try {
		const view = await Promise.race([
			OnboardingApi.view(guildId),
			new Promise<null>((resolve) => setTimeout(resolve, DECISION_TIMEOUT_MS, null)),
		]);
		void Onboardings.ensure(0);
		if (!view?.enabled || view.sections.length === 0 || view.state === null || view.state.finished) return false;
		if (channelId) await OnboardingApi.saveProgress(guildId, {channel_id: channelId});
	} catch (error) {
		// Also when the instance has it turned off.
		logger.debug('No onboarding for a new member', error);
		return false;
	}
	opened.add(keyOf(guildId));
	NavigationCommands.selectGuild(guildId, undefined, mode);
	// The dialog of the invite closes itself first: it takes away the topmost one.
	setTimeout(() => void openOnboarding(guildId), 0);
	return true;
}

/** Whoever left it halfway goes on when they open the community the next time. */
reaction(
	() => {
		const guildId = Navigation.guildId;
		return guildId && Guilds.getGuild(guildId)?.visiting === false && Onboardings.isUnfinished(guildId)
			? guildId
			: null;
	},
	(guildId) => {
		if (guildId && !opened.has(keyOf(guildId)) && !Modal.hasModalOpen()) void openOnboarding(guildId);
	},
	{delay: 500},
);
