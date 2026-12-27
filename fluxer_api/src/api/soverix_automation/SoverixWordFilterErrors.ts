// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SoverixWordFilterErrorCodes,
	type SoverixWordFilterPlace,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import {FluxerError, type FluxerErrorStatus} from '@fluxer/errors/src/FluxerError';
import type {SoverixWordFilterOutcome} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';

/* The web client translates these by code. The English message is for API users. */

const define =
	(status: FluxerErrorStatus, code: string, message: string) =>
	(data?: Record<string, unknown>): FluxerError =>
		new FluxerError({status, code, message, data});

const NAMES = {message: 'message', nickname: 'nickname', thread: 'title', webhook: 'message'} as const;

/** Never says which word it was: the settings belong to the community. Tells the member about a warning or a timeout. */
export class SoverixWordFilterBlockedError extends FluxerError {
	constructor(outcome: SoverixWordFilterOutcome | null = null, place: SoverixWordFilterPlace | null = null) {
		super({
			status: 403,
			code: SoverixWordFilterErrorCodes.BLOCKED,
			message: `Your ${NAMES[place ?? 'message']} contains an expression that this community does not allow.`,
			data:
				outcome || place
					? {
							...(place && {place}),
							...(outcome && {
								warnings: outcome.warnings,
								warning_limit: outcome.warning_limit,
								timeout_minutes: outcome.timeout === 'applied' ? outcome.timeout_minutes : null,
							}),
						}
					: undefined,
		});
	}
}

export const wordFilterDisabledError = define(
	403,
	SoverixWordFilterErrorCodes.FEATURE_DISABLED,
	'The word filter is turned off on this instance.',
);
export const wordFilterChannelUnavailableError = define(
	400,
	SoverixWordFilterErrorCodes.CHANNEL_UNAVAILABLE,
	'Soverix cannot write to this channel. Choose a text or announcement channel of this community.',
);
export const wordFilterChannelForbiddenError = define(
	403,
	SoverixWordFilterErrorCodes.CHANNEL_FORBIDDEN,
	'You can only choose a log channel you can see and write to yourself.',
);
export const wordFilterLogChannelNeededError = define(
	400,
	SoverixWordFilterErrorCodes.LOG_CHANNEL_NEEDED,
	'Choose a log channel: without one, an entry that is only logged does nothing.',
);
export const wordFilterEntryInvalidError = define(
	400,
	SoverixWordFilterErrorCodes.ENTRY_INVALID,
	'This entry is too short for its mode, or has nothing the filter can look for.',
);
export const wordFilterTooManyError = define(400, SoverixWordFilterErrorCodes.TOO_MANY, 'There are too many entries.');
export const wordFilterExemptionInvalidError = define(
	400,
	SoverixWordFilterErrorCodes.EXEMPTION_INVALID,
	'An exempt role or channel is not in this community. The @everyone role cannot be exempt.',
);
export const wordFilterTimeoutForbiddenError = define(
	403,
	SoverixWordFilterErrorCodes.TIMEOUT_FORBIDDEN,
	'You need the permission to time out members to change what the word filter does with warnings and timeouts.',
);
export const wordFilterResetForbiddenError = define(
	403,
	SoverixWordFilterErrorCodes.RESET_FORBIDDEN,
	'You can only reset the warnings of members below you, and not your own.',
);
