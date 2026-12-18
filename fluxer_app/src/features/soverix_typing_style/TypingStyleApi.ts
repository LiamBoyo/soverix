// SPDX-License-Identifier: AGPL-3.0-or-later

import {http} from '@app/features/platform/transport/RestTransport';
import {failureCode} from '@app/features/platform/utils/ResponseInspection';
import {type TypingStyleTextKey, typingStyleText} from '@app/features/soverix_typing_style/TypingStyleMessages';
import {SoverixTypingStyleErrorCodes} from '@fluxer/constants/src/SoverixTypingStyleConstants';
import type {
	SoverixOwnTypingStyleResponse,
	SoverixTypingStyleUpdateBody,
} from '@fluxer/schema/src/domains/user/SoverixTypingStyleSchemas';

const OWN_PATH = '/users/@me/soverix-typing-style';

export const TypingStyleApi = {
	config: async () => (await http.get<{enabled: boolean}>('/soverix/typing-style/config')).body,
	own: async () => (await http.get<SoverixOwnTypingStyleResponse>(OWN_PATH)).body,
	update: async (body: SoverixTypingStyleUpdateBody) =>
		(await http.patch<SoverixOwnTypingStyleResponse>(OWN_PATH, {body})).body,
};

const ERROR_TEXT: Readonly<Record<string, TypingStyleTextKey>> = {
	[SoverixTypingStyleErrorCodes.FEATURE_DISABLED]: 'errorDisabled',
	[SoverixTypingStyleErrorCodes.EMOJI_UNAVAILABLE]: 'errorEmoji',
};

export function typingStyleErrorText(error: unknown): string {
	return typingStyleText(ERROR_TEXT[failureCode(error) ?? ''] ?? 'errorGeneric');
}
