// SPDX-License-Identifier: AGPL-3.0-or-later

import {SoverixTypingStyleErrorCodes} from '@fluxer/constants/src/SoverixTypingStyleConstants';
import {FluxerError} from '@fluxer/errors/src/FluxerError';

/* The web client translates these by code. The English message is for API users. */

export const typingStylesDisabledError = () =>
	new FluxerError({
		status: 403,
		code: SoverixTypingStyleErrorCodes.FEATURE_DISABLED,
		message: 'Custom typing indicators are turned off on this instance.',
	});

export const typingStyleEmojiUnavailableError = (index: number) =>
	new FluxerError({
		status: 400,
		code: SoverixTypingStyleErrorCodes.EMOJI_UNAVAILABLE,
		message: 'Use a custom emoji from a server you are a member of.',
		data: {index},
	});
