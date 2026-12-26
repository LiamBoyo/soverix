// SPDX-License-Identifier: AGPL-3.0-or-later

import {http} from '@app/features/platform/transport/RestTransport';
import {failureCode, failureContext} from '@app/features/platform/utils/ResponseInspection';
import {type AutomationTextKey, automationText} from '@app/features/soverix_automation/AutomationMessages';
import {APIErrorCodes} from '@fluxer/constants/src/ApiErrorCodes';
import {SoverixAutomationErrorCodes} from '@fluxer/constants/src/SoverixAutomationConstants';
import {SoverixAutoRoleErrorCodes} from '@fluxer/constants/src/SoverixAutoRoleConstants';
import {SoverixProtectionErrorCodes} from '@fluxer/constants/src/SoverixProtectionConstants';
import {SoverixWordFilterErrorCodes} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {
	SoverixAutomationSettingsResponse,
	SoverixAutomationTestBody,
	SoverixAutomationTestResponse,
	SoverixAutomationUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixAutomationSchemas';
import type {
	SoverixAutoRoleResponse,
	SoverixAutoRoleUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixAutoRoleSchemas';
import type {
	SoverixProtectionResponse,
	SoverixProtectionTestBody,
	SoverixProtectionTestResponse,
	SoverixProtectionUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixProtectionSchemas';
import type {
	SoverixWordFilterMemberWarnings,
	SoverixWordFilterResponse,
	SoverixWordFilterTestBody,
	SoverixWordFilterTestResponse,
	SoverixWordFilterTimeoutsPage,
	SoverixWordFilterUpdateBody,
	SoverixWordFilterWarningsPage,
	SoverixWordFilterWarningsResetResponse,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';

const guildPath = (guildId: string) => `/guilds/${guildId}/soverix-automation`;

export const AutomationApi = {
	config: async () =>
		(
			await http.get<{enabled: boolean; word_filter?: boolean; auto_role?: boolean; protection?: boolean}>(
				'/soverix/automation/config',
			)
		).body,
	settings: async (guildId: string) => (await http.get<SoverixAutomationSettingsResponse>(guildPath(guildId))).body,
	save: async (guildId: string, body: SoverixAutomationUpdateBody) =>
		(await http.put<SoverixAutomationSettingsResponse>(guildPath(guildId), {body})).body,
	sendTest: async (guildId: string, body: SoverixAutomationTestBody) =>
		(await http.post<SoverixAutomationTestResponse>(`${guildPath(guildId)}/test`, {body})).body.message_id,
	deleteTest: async (guildId: string, messageId: string) => {
		await http.delete(`${guildPath(guildId)}/test/${messageId}`);
	},
	autoRole: async (guildId: string) =>
		(await http.get<SoverixAutoRoleResponse>(`${guildPath(guildId)}/auto-role`)).body,
	saveAutoRole: async (guildId: string, body: SoverixAutoRoleUpdateBody) =>
		(await http.put<SoverixAutoRoleResponse>(`${guildPath(guildId)}/auto-role`, {body})).body,
	wordFilter: async (guildId: string) =>
		(await http.get<SoverixWordFilterResponse>(`${guildPath(guildId)}/word-filter`)).body,
	saveWordFilter: async (guildId: string, body: SoverixWordFilterUpdateBody) =>
		(
			await http.put<SoverixWordFilterResponse>(`${guildPath(guildId)}/word-filter`, {
				body,
				suppressContentBlockedModal: true,
			})
		).body,
	testWordFilter: async (guildId: string, body: SoverixWordFilterTestBody) =>
		(
			await http.post<SoverixWordFilterTestResponse>(`${guildPath(guildId)}/word-filter/test`, {
				body,
				suppressContentBlockedModal: true,
			})
		).body,
	protection: async (guildId: string) =>
		(await http.get<SoverixProtectionResponse>(`${guildPath(guildId)}/protection`)).body,
	saveProtection: async (guildId: string, body: SoverixProtectionUpdateBody) =>
		(
			await http.put<SoverixProtectionResponse>(`${guildPath(guildId)}/protection`, {
				body,
				suppressContentBlockedModal: true,
			})
		).body,
	testProtection: async (guildId: string, body: SoverixProtectionTestBody) =>
		(
			await http.post<SoverixProtectionTestResponse>(`${guildPath(guildId)}/protection/test`, {
				body,
				suppressContentBlockedModal: true,
			})
		).body,
	warnings: async (guildId: string, page: number) =>
		(await http.get<SoverixWordFilterWarningsPage>(`${guildPath(guildId)}/word-filter/warnings?page=${page}`)).body,
	timeouts: async (guildId: string, page: number) =>
		(await http.get<SoverixWordFilterTimeoutsPage>(`${guildPath(guildId)}/word-filter/timeouts?page=${page}`)).body,
	memberWarnings: async (guildId: string, userId: string) =>
		(await http.get<SoverixWordFilterMemberWarnings>(`${guildPath(guildId)}/word-filter/warnings/${userId}`)).body,
	resetWarnings: async (guildId: string, userId: string) =>
		(await http.delete<SoverixWordFilterWarningsResetResponse>(`${guildPath(guildId)}/word-filter/warnings/${userId}`))
			.body.cleared,
};

const ERROR_TEXT: Readonly<Record<string, AutomationTextKey>> = {
	[SoverixAutomationErrorCodes.CHANNEL_FORBIDDEN]: 'errorChannelForbidden',
	[SoverixAutomationErrorCodes.CHANNEL_UNAVAILABLE]: 'errorChannelUnavailable',
	[SoverixAutomationErrorCodes.FEATURE_DISABLED]: 'errorDisabled',
	[SoverixAutomationErrorCodes.INCOMPLETE]: 'errorIncomplete',
	[SoverixAutomationErrorCodes.LINK_UNAVAILABLE]: 'errorLinkUnavailable',
	[SoverixAutoRoleErrorCodes.ACCEPT_DISABLED]: 'rolesAcceptOff',
	[SoverixAutoRoleErrorCodes.ACCEPT_UNAVAILABLE]: 'rolesErrorAccept',
	[SoverixAutoRoleErrorCodes.FEATURE_DISABLED]: 'rolesErrorDisabled',
	[SoverixAutoRoleErrorCodes.INCOMPLETE]: 'rolesErrorIncomplete',
	[SoverixAutoRoleErrorCodes.ROLE_DANGEROUS]: 'rolesErrorDangerous',
	[SoverixAutoRoleErrorCodes.ROLE_FORBIDDEN]: 'rolesErrorForbidden',
	[SoverixAutoRoleErrorCodes.ROLE_UNAVAILABLE]: 'rolesErrorUnavailable',
	[SoverixProtectionErrorCodes.DOMAIN_INVALID]: 'protectionErrorDomain',
	[SoverixProtectionErrorCodes.FEATURE_DISABLED]: 'protectionErrorDisabled',
	[SoverixProtectionErrorCodes.PARTNER_INVALID]: 'protectionErrorPartner',
	[SoverixProtectionErrorCodes.TOO_MANY]: 'protectionErrorTooMany',
	[SoverixWordFilterErrorCodes.CHANNEL_FORBIDDEN]: 'errorChannelForbidden',
	[SoverixWordFilterErrorCodes.CHANNEL_UNAVAILABLE]: 'errorChannelUnavailable',
	[SoverixWordFilterErrorCodes.ENTRY_INVALID]: 'wordsErrorEntry',
	[SoverixWordFilterErrorCodes.EXEMPTION_INVALID]: 'wordsErrorExemption',
	[SoverixWordFilterErrorCodes.FEATURE_DISABLED]: 'wordsErrorDisabled',
	[SoverixWordFilterErrorCodes.LOG_CHANNEL_NEEDED]: 'wordsErrorLogChannel',
	[SoverixWordFilterErrorCodes.RESET_FORBIDDEN]: 'wordsErrorReset',
	[SoverixWordFilterErrorCodes.TIMEOUT_FORBIDDEN]: 'wordsErrorTimeout',
	[SoverixWordFilterErrorCodes.TOO_MANY]: 'wordsErrorTooMany',
};

/** `blocked`: what to say when the phrase bans of the instance refused the request. */
export function automationErrorText(error: unknown, blocked: AutomationTextKey = 'errorBlocked'): string {
	const code = failureCode(error) ?? '';
	const text = automationText(code === APIErrorCodes.CONTENT_BLOCKED ? blocked : (ERROR_TEXT[code] ?? 'errorGeneric'));
	// Which entry of a list it is about.
	const entry = failureContext(error)?.text;
	return typeof entry === 'string' && ERROR_TEXT[code] ? `${text} (${entry})` : text;
}
