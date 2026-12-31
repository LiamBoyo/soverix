// SPDX-License-Identifier: AGPL-3.0-or-later

import {http} from '@app/features/platform/transport/RestTransport';
import {failureCode} from '@app/features/platform/utils/ResponseInspection';
import {type ApplicationTextKey, applicationText} from '@app/features/soverix_applications/ApplicationMessages';
import {APIErrorCodes} from '@fluxer/constants/src/ApiErrorCodes';
import {SoverixApplicationErrorCodes as Codes} from '@fluxer/constants/src/SoverixApplicationConstants';
import type {
	SoverixApplicationForm,
	SoverixApplicationSubmitBody,
	SoverixOwnApplication,
	SoverixOwnApplicationsResponse,
} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';

const OWN = '/users/@me/soverix-applications';

/** Where the form is. At least one of them. */
export interface ApplicationTarget {
	guildId: string | null;
	invite: string | null;
}

export const ApplicationApi = {
	mine: async () => (await http.get<SoverixOwnApplicationsResponse>(OWN)).body,
	form: async ({guildId, invite}: ApplicationTarget) =>
		(
			await http.get<SoverixApplicationForm>('/soverix/applications/form', {
				query: {...(guildId && {guild_id: guildId}), ...(invite && {invite})},
			})
		).body,
	send: async (body: SoverixApplicationSubmitBody) =>
		(await http.post<SoverixOwnApplication>('/soverix/applications', {body})).body,
	withdraw: async (guildId: string) => (await http.delete<SoverixOwnApplication>(`${OWN}/${guildId}`)).body,
	join: async (guildId: string) => {
		await http.post(`${OWN}/${guildId}/join`, {body: {}});
	},
	dropOffer: async (guildId: string) => {
		await http.delete(`${OWN}/${guildId}/offer`);
	},
};

const ERROR_TEXT: Readonly<Record<string, ApplicationTextKey>> = {
	[APIErrorCodes.RATE_LIMITED]: 'errorTooFast',
	[APIErrorCodes.RESOURCE_LOCKED]: 'errorTooFast',
	[APIErrorCodes.CONTENT_BLOCKED]: 'errorBlocked',
	[APIErrorCodes.USER_BANNED_FROM_GUILD]: 'errorBanned',
	[APIErrorCodes.USER_IP_BANNED_FROM_GUILD]: 'errorBanned',
	[APIErrorCodes.ACCOUNT_LIMITED]: 'errorLimited',
	[APIErrorCodes.GUILD_VISIT_AGE_RESTRICTED]: 'errorAge',
	[APIErrorCodes.MAX_GUILDS]: 'errorGuildLimit',
	[APIErrorCodes.MAX_GUILD_MEMBERS]: 'errorGuildFull',
	[APIErrorCodes.INVITES_DISABLED]: 'paused_invites',
	[Codes.FEATURE_DISABLED]: 'errorDisabled',
	[Codes.PAUSED]: 'pausedTitle',
	[Codes.FORM_UNAVAILABLE]: 'errorUnavailable',
	[Codes.FORM_CHANGED]: 'changed',
	[Codes.RULES_NOT_ACCEPTED]: 'changed',
	[Codes.ANSWER_INVALID]: 'problems',
	[Codes.TOO_MANY_OPEN]: 'errorTooManyOpen',
	[Codes.TOO_EARLY]: 'errorTooEarly',
	[Codes.UNKNOWN]: 'errorUnknown',
	[Codes.ALREADY_OPEN]: 'title_open',
	[Codes.ALREADY_DECIDED]: 'errorDecided',
};

export const applicationErrorText = (error: unknown): string =>
	applicationText(ERROR_TEXT[failureCode(error) ?? ''] ?? 'errorGeneric');
