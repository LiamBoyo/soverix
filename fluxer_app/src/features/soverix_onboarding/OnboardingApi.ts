// SPDX-License-Identifier: AGPL-3.0-or-later

import {http} from '@app/features/platform/transport/RestTransport';
import {failureCode} from '@app/features/platform/utils/ResponseInspection';
import {type OnboardingTextKey, onboardingText} from '@app/features/soverix_onboarding/OnboardingMessages';
import {APIErrorCodes} from '@fluxer/constants/src/ApiErrorCodes';
import {SoverixOnboardingErrorCodes} from '@fluxer/constants/src/SoverixOnboardingConstants';
import {SoverixHomeErrorCodes} from '@fluxer/constants/src/SoverixServerHomeConstants';
import type {
	SoverixOnboardingListResponse,
	SoverixOnboardingProgressBody,
	SoverixOnboardingResponse,
	SoverixOnboardingRoleResponse,
	SoverixOnboardingSettingsResponse,
	SoverixOnboardingState,
	SoverixOnboardingUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';

type StateResponse = {state: SoverixOnboardingState | null};

const pathOf = (guildId: string) => `/guilds/${guildId}/soverix-onboarding`;

export const OnboardingApi = {
	config: async () => (await http.get<{enabled: boolean}>('/soverix/onboarding/config')).body,
	list: async () => (await http.get<SoverixOnboardingListResponse>('/users/@me/soverix-onboarding')).body,
	view: async (guildId: string) => (await http.get<SoverixOnboardingResponse>(pathOf(guildId))).body,
	saveProgress: async (guildId: string, body: SoverixOnboardingProgressBody) =>
		(await http.patch<StateResponse>(`${pathOf(guildId)}/@me`, {body})).body.state,
	accept: async (guildId: string, version: number) =>
		(await http.post<StateResponse>(`${pathOf(guildId)}/@me/accept`, {body: {version}})).body.state,
	finish: async (guildId: string) =>
		(await http.post<StateResponse>(`${pathOf(guildId)}/@me/finish`, {body: {}})).body.state,
	pickRole: async (guildId: string, roleId: string) =>
		(await http.put<SoverixOnboardingRoleResponse>(`${pathOf(guildId)}/@me/roles/${roleId}`, {body: {}})).body,
	dropRole: async (guildId: string, roleId: string) =>
		(await http.delete<SoverixOnboardingRoleResponse>(`${pathOf(guildId)}/@me/roles/${roleId}`)).body,
	settings: async (guildId: string) =>
		(await http.get<SoverixOnboardingSettingsResponse>(`${pathOf(guildId)}/settings`)).body,
	save: async (guildId: string, body: SoverixOnboardingUpdateBody) =>
		(await http.put<SoverixOnboardingSettingsResponse>(`${pathOf(guildId)}/settings`, {body})).body,
	uploadImage: async (guildId: string, image: string) =>
		(await http.put<SoverixOnboardingSettingsResponse>(`${pathOf(guildId)}/image`, {body: {image}})).body,
	removeImage: async (guildId: string) =>
		(await http.delete<SoverixOnboardingSettingsResponse>(`${pathOf(guildId)}/image`)).body,
};

const ERROR_TEXT: Readonly<Record<string, OnboardingTextKey>> = {
	[APIErrorCodes.CONTENT_BLOCKED]: 'errorBlocked',
	[APIErrorCodes.COMMUNICATION_DISABLED]: 'errorTimedOut',
	[APIErrorCodes.GUILD_VERIFICATION_REQUIRED]: 'errorVerification',
	[APIErrorCodes.MAX_SELF_ASSIGNED_ROLES]: 'errorRoleLimit',
	[APIErrorCodes.RATE_LIMITED]: 'errorTooFast',
	// The texts go through the same checks as the ones of the home page.
	[SoverixHomeErrorCodes.LINK_NOT_HTTPS]: 'errorNotHttps',
	[SoverixOnboardingErrorCodes.FEATURE_DISABLED]: 'errorDisabled',
	[SoverixOnboardingErrorCodes.NOT_AVAILABLE]: 'goneText',
	[SoverixOnboardingErrorCodes.RULES_REQUIRED]: 'blockedMessage',
	[SoverixOnboardingErrorCodes.RULES_CHANGED]: 'errorRulesChanged',
	[SoverixOnboardingErrorCodes.RULES_EMPTY]: 'errorRulesEmpty',
	[SoverixOnboardingErrorCodes.ROLE_UNAVAILABLE]: 'errorRole',
	[SoverixOnboardingErrorCodes.ROLE_LIMIT]: 'errorRoleLimit',
	[SoverixOnboardingErrorCodes.CHANNEL_UNAVAILABLE]: 'errorChannel',
	[SoverixOnboardingErrorCodes.IMAGE_UNUSABLE]: 'errorImage',
};

export const onboardingErrorText = (error: unknown): string =>
	onboardingText(ERROR_TEXT[failureCode(error) ?? ''] ?? 'errorGeneric');
