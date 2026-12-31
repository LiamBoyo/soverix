// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Guild} from '@app/api/models/Guild';
import {GuildMember} from '@app/api/models/GuildMember';
import type {User} from '@app/api/models/User';
import {checkGuildVerificationWithGuildModel} from '@app/api/utils/GuildVerificationUtils';
import {
	GuildFeatures,
	GuildVerificationLevel,
	getEffectiveGuildVerificationLevel,
} from '@fluxer/constants/src/GuildConstants';
import {getGuildVerificationWait} from '@fluxer/constants/src/GuildVerificationRules';
import {FluxerError} from '@fluxer/errors/src/FluxerError';
import {snowflakeToDate} from '@fluxer/snowflake/src/Snowflake';

/** When the account does not pass and no event told us otherwise. */
const ACCOUNT_RETRY_MS = 24 * 60 * 60_000;

/** When the verification level of the community may be met, or null when it is met now. */
export function soverixVerificationRetryAt(guild: Guild, member: GuildMember, user: User): number | null {
	try {
		// A role would exempt the member from the verification. Here nobody is exempt.
		checkGuildVerificationWithGuildModel({
			user,
			guild,
			member: new GuildMember({...member.toRow(), role_ids: new Set()}),
		});
		return null;
	} catch (error) {
		if (!(error instanceof FluxerError)) throw error;
	}
	const wait = getGuildVerificationWait({
		verificationLevel: getEffectiveGuildVerificationLevel(
			guild.verificationLevel ?? GuildVerificationLevel.NONE,
			guild.features.has(GuildFeatures.DISCOVERABLE),
		),
		accountCreatedAt: snowflakeToDate(user.id).getTime(),
		memberJoinedAt: member.joinedAt.getTime(),
		now: Date.now(),
	});
	return wait?.endsAt ?? Date.now() + ACCOUNT_RETRY_MS;
}
