// SPDX-License-Identifier: AGPL-3.0-or-later

import {http} from '@app/features/platform/transport/RestTransport';
import {failureCode} from '@app/features/platform/utils/ResponseInspection';
import {type GuildTagTextKey, guildTagText} from '@app/features/soverix_guild_tags/GuildTagMessages';
import {SoverixGuildTagErrorCodes} from '@fluxer/constants/src/SoverixGuildTagConstants';
import type {
	SoverixGuildTagCardResponse,
	SoverixGuildTagIconCategory,
	SoverixGuildTagSettingsResponse,
	SoverixGuildTagUpdateRequest,
	SoverixOwnGuildTagResponse,
} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';

const guildPath = (guildId: string) => `/guilds/${guildId}/soverix-tag`;
const OWN_PATH = '/users/@me/soverix-guild-tag';

export const GuildTagApi = {
	config: async () => (await http.get<{enabled: boolean}>('/soverix/guild-tags/config')).body,
	icons: async () =>
		(await http.get<{categories: Array<SoverixGuildTagIconCategory>}>('/soverix/guild-tags/icons')).body.categories,
	card: async (guildId: string) => (await http.get<SoverixGuildTagCardResponse>(`/soverix/guild-tags/${guildId}`)).body,
	settings: async (guildId: string) => (await http.get<SoverixGuildTagSettingsResponse>(guildPath(guildId))).body,
	save: async (guildId: string, body: SoverixGuildTagUpdateRequest) =>
		(await http.put<SoverixGuildTagSettingsResponse>(guildPath(guildId), {body})).body,
	own: async () => (await http.get<SoverixOwnGuildTagResponse>(OWN_PATH)).body,
	select: async (guildId: string | null) =>
		(await http.put<SoverixOwnGuildTagResponse>(OWN_PATH, {body: {guild_id: guildId}})).body,
};

const ERROR_TEXT: Readonly<Record<string, GuildTagTextKey>> = {
	[SoverixGuildTagErrorCodes.BLOCKED]: 'errorBlocked',
	[SoverixGuildTagErrorCodes.COOLDOWN]: 'errorCooldown',
	[SoverixGuildTagErrorCodes.FEATURE_DISABLED]: 'errorDisabled',
	[SoverixGuildTagErrorCodes.ICON_UNAVAILABLE]: 'errorIcon',
	[SoverixGuildTagErrorCodes.STAFF_DISABLED]: 'staffDisabled',
	[SoverixGuildTagErrorCodes.UNAVAILABLE]: 'cardUnavailable',
};

export function guildTagErrorText(error: unknown): string {
	return guildTagText(ERROR_TEXT[failureCode(error) ?? ''] ?? 'errorGeneric');
}
