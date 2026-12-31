// SPDX-License-Identifier: AGPL-3.0-or-later

import {isGuildMemberTimedOut} from '@app/api/guild/GuildModel';
import {assertSoverixRulesAccepted} from '@app/api/soverix_onboarding/SoverixOnboardingGate';
import {CommunicationDisabledError} from '@fluxer/errors/src/domains/moderation/CommunicationDisabledError';
import type {GuildMemberResponse} from '@fluxer/schema/src/domains/guild/GuildMemberSchemas';

export function assertGuildMemberCanCommunicate(member?: GuildMemberResponse | null): void {
	assertSoverixRulesAccepted(member);
	if (isGuildMemberTimedOut(member)) {
		throw new CommunicationDisabledError();
	}
}
