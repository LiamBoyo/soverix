// SPDX-License-Identifier: AGPL-3.0-or-later

import {http} from '@app/features/platform/transport/RestTransport';
import {failureCode, failureContext} from '@app/features/platform/utils/ResponseInspection';
import {type ServerHomeTextKey, serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import {APIErrorCodes} from '@fluxer/constants/src/ApiErrorCodes';
import {SoverixHomeErrorCodes} from '@fluxer/constants/src/SoverixServerHomeConstants';
import type {
	SoverixHomeNewcomersResponse,
	SoverixHomePrivacyResponse,
	SoverixHomeRankingResponse,
	SoverixHomeResponse,
	SoverixHomeSettingsResponse,
	SoverixHomeUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';

const homePath = (guildId: string) => `/guilds/${guildId}/soverix-home`;

export const ServerHomeApi = {
	config: async () => (await http.get<{enabled: boolean}>('/soverix/server-home/config')).body,
	privacy: async () => (await http.get<SoverixHomePrivacyResponse>('/users/@me/soverix-home')).body,
	setShown: async (shown: boolean) =>
		(await http.patch<SoverixHomePrivacyResponse>('/users/@me/soverix-home', {body: {shown}})).body,
	home: async (guildId: string) => (await http.get<SoverixHomeResponse>(homePath(guildId))).body,
	ranking: async (guildId: string) =>
		(await http.get<SoverixHomeRankingResponse>(`${homePath(guildId)}/blocks/ranking`)).body,
	newcomers: async (guildId: string) =>
		(await http.get<SoverixHomeNewcomersResponse>(`${homePath(guildId)}/blocks/newcomers`)).body,
	settings: async (guildId: string) =>
		(await http.get<SoverixHomeSettingsResponse>(`${homePath(guildId)}/settings`)).body,
	save: async (guildId: string, body: SoverixHomeUpdateBody) =>
		(await http.put<SoverixHomeSettingsResponse>(`${homePath(guildId)}/settings`, {body})).body,
	uploadCover: async (guildId: string, image: string) =>
		(await http.put<SoverixHomeSettingsResponse>(`${homePath(guildId)}/cover`, {body: {image}})).body,
	removeCover: async (guildId: string) =>
		(await http.delete<SoverixHomeSettingsResponse>(`${homePath(guildId)}/cover`)).body,
};

const ERROR_TEXT: Readonly<Record<string, ServerHomeTextKey>> = {
	[APIErrorCodes.CONTENT_BLOCKED]: 'errorBlocked',
	[SoverixHomeErrorCodes.FEATURE_DISABLED]: 'errorDisabled',
	[SoverixHomeErrorCodes.ROLE_UNAVAILABLE]: 'errorRole',
	[SoverixHomeErrorCodes.LINK_NOT_HTTPS]: 'errorNotHttps',
	[SoverixHomeErrorCodes.CHANNEL_UNAVAILABLE]: 'errorChannel',
	[SoverixHomeErrorCodes.COVER_UNUSABLE]: 'errorCover',
};

export function serverHomeErrorText(error: unknown): string {
	const text = serverHomeText(ERROR_TEXT[failureCode(error) ?? ''] ?? 'errorGeneric');
	const link = failureContext(error)?.link;
	return typeof link === 'string' ? `${text} (${link})` : text;
}
