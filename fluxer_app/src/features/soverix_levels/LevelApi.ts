// SPDX-License-Identifier: AGPL-3.0-or-later

import {http} from '@app/features/platform/transport/RestTransport';
import {failureCode} from '@app/features/platform/utils/ResponseInspection';
import {levelText} from '@app/features/soverix_levels/LevelMessages';
import {SoverixLevelErrorCodes} from '@fluxer/constants/src/SoverixLevelConstants';
import type {
	SoverixLeaderboardResponse,
	SoverixLevelProgressResponse,
	SoverixLevelSettingsUpdateRequest,
	SoverixOwnLevelResponse,
	SoverixRankCardResponse,
} from '@fluxer/schema/src/domains/user/SoverixLevelSchemas';

const OWN_PATH = '/users/@me/soverix-level';
const userPath = (userId: string) => `/soverix/levels/users/${userId}`;

export const LevelApi = {
	config: async () => (await http.get<{enabled: boolean}>('/soverix/levels/config')).body,
	own: async () => (await http.get<SoverixOwnLevelResponse>(OWN_PATH)).body,
	updateSettings: async (body: SoverixLevelSettingsUpdateRequest) =>
		(await http.patch<SoverixOwnLevelResponse>(OWN_PATH, {body})).body,
	profile: async (userId: string) => (await http.get<SoverixLevelProgressResponse>(`${userPath(userId)}/profile`)).body,
	card: async (userId: string) => (await http.get<SoverixRankCardResponse>(`${userPath(userId)}/card`)).body,
	leaderboard: async (page: number) =>
		(await http.get<SoverixLeaderboardResponse>(`/soverix/levels/leaderboard?page=${page}`)).body,
};

/** True when the API answered that the level or card is not public (hidden, excluded or unknown user). */
export const isNotPublic = (error: unknown) => failureCode(error) === SoverixLevelErrorCodes.NOT_PUBLIC;

/** A short, translated reason for the user. */
export function levelErrorText(error: unknown): string {
	switch (failureCode(error)) {
		case SoverixLevelErrorCodes.NOT_PUBLIC:
			return levelText('notPublic');
		case SoverixLevelErrorCodes.FEATURE_DISABLED:
			return levelText('errorDisabled');
		default:
			return levelText('errorGeneric');
	}
}
