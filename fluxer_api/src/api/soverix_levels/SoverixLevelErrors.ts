// SPDX-License-Identifier: AGPL-3.0-or-later

import {SoverixLevelErrorCodes} from '@fluxer/constants/src/SoverixLevelConstants';
import {FluxerError} from '@fluxer/errors/src/FluxerError';

/* The web client translates these by code. The English message is for API users. */

export const levelsDisabledError = () =>
	new FluxerError({
		status: 403,
		code: SoverixLevelErrorCodes.FEATURE_DISABLED,
		message: 'Levels are turned off on this instance.',
	});

/** One answer for hidden, excluded and unknown users alike. */
export const levelNotPublicError = () =>
	new FluxerError({
		status: 404,
		code: SoverixLevelErrorCodes.NOT_PUBLIC,
		message: "This user's level is not public.",
	});

export const levelsStoreUnavailableError = () =>
	new FluxerError({
		status: 409,
		code: SoverixLevelErrorCodes.STORE_UNAVAILABLE,
		message: 'Levels need a standalone Valkey; this instance keeps its KV elsewhere.',
	});

export const levelsInvalidTuningError = (key: string) =>
	new FluxerError({
		status: 400,
		code: SoverixLevelErrorCodes.INVALID_TUNING,
		message: `The value of ${key} is out of range.`,
		data: {key},
	});
