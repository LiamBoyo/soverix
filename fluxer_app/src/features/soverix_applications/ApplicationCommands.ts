// SPDX-License-Identifier: AGPL-3.0-or-later

import Guilds from '@app/features/guild/state/Guilds';
import SessionManager from '@app/features/platform/state/AuthSession';
import {failureCode, failureContext} from '@app/features/platform/utils/ResponseInspection';
import type {ApplicationTarget} from '@app/features/soverix_applications/ApplicationApi';
import {dropOldApplicationDrafts} from '@app/features/soverix_applications/ApplicationDrafts';
import {applicationText} from '@app/features/soverix_applications/ApplicationMessages';
import Applications from '@app/features/soverix_applications/Applications';
import Modal from '@app/features/ui/state/Modal';
import {
	SOVERIX_APPLICATIONS_FEATURE,
	SoverixApplicationErrorCodes,
} from '@fluxer/constants/src/SoverixApplicationConstants';
import {reaction} from 'mobx';

/** The offers whose window has opened since the client was started: by itself it opens only once. */
const opened = new Set<string>();
const keyOf = (guildId: string) => `${SessionManager.userId}:${guildId}`;

/** The form, or what became of the application. After a dialog that closes itself: it takes away the topmost one. */
export function openApplication(target: ApplicationTarget): void {
	if (target.guildId) opened.add(keyOf(target.guildId));
	setTimeout(async () => {
		const {openApplicationModal} = await import('@app/features/soverix_applications/ApplicationModal');
		openApplicationModal(target);
	}, 0);
}

export async function openMyApplications(): Promise<void> {
	const {openMyApplicationsModal} = await import('@app/features/soverix_applications/MyApplicationsModal');
	openMyApplicationsModal();
}

/** For upstream code: whether somebody who is not a member has to apply, by the features of the community. */
export const takesApplications = (features: Iterable<string> | null | undefined): boolean =>
	features ? [...features].includes(SOVERIX_APPLICATIONS_FEATURE) : false;

/** For the buttons of upstream that join a community. */
export const joinLabel = (features: Iterable<string> | null | undefined, label: string): string =>
	takesApplications(features) ? applicationText('apply') : label;

/** For upstream code: when a join was refused because it needs an application, opens it (true). */
export function openRequiredApplication(error: unknown): boolean {
	const code = failureCode(error);
	if (code !== SoverixApplicationErrorCodes.REQUIRED && code !== SoverixApplicationErrorCodes.PAUSED) return false;
	const guildId = failureContext(error)?.guild_id;
	if (typeof guildId !== 'string') return false;
	// The API kept the invite they came with.
	openApplication({guildId, invite: null});
	return true;
}

/*
 * A join that nobody saw being refused, like the one of an invite while signing up: the form opens by itself, once.
 */
reaction(
	() =>
		Modal.hasModalOpen()
			? null
			: (Applications.offers.find(
					({fresh, guild}) => fresh && !opened.has(keyOf(guild.id)) && !Guilds.getGuild(guild.id),
				)?.guild.id ?? null),
	(guildId) => guildId && openApplication({guildId, invite: null}),
	{delay: 500},
);
reaction(
	() => SessionManager.isConnected,
	(isConnected) => isConnected && dropOldApplicationDrafts(),
);
