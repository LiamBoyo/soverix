// SPDX-License-Identifier: AGPL-3.0-or-later

import {http} from '@app/features/platform/transport/RestTransport';
import {failureCode, failureContext} from '@app/features/platform/utils/ResponseInspection';
import {type AutomationTextKey, automationText} from '@app/features/soverix_automation/AutomationMessages';
import {APIErrorCodes} from '@fluxer/constants/src/ApiErrorCodes';
import {SoverixAutomationErrorCodes} from '@fluxer/constants/src/SoverixAutomationConstants';
import {SoverixAutoRoleErrorCodes} from '@fluxer/constants/src/SoverixAutoRoleConstants';
import {SoverixCaseErrorCodes, type SoverixCaseKind} from '@fluxer/constants/src/SoverixCaseConstants';
import {SoverixProtectionErrorCodes} from '@fluxer/constants/src/SoverixProtectionConstants';
import {SoverixWordFilterErrorCodes} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {
	SoverixAutomationSender,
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
	SoverixCase,
	SoverixCaseAccessResponse,
	SoverixCasePage,
	SoverixCaseSettingsBody,
	SoverixCaseSettingsResponse,
	SoverixCaseSummary,
	SoverixCaseVoidResponse,
	SoverixCaseWarnPreview,
	SoverixCaseWarnResponse,
} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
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

const casesPath = (guildId: string) => `${guildPath(guildId)}/cases`;

/** The message that a warning is about. */
export interface CaseMessage {
	channel_id: string;
	message_id: string;
}

/** See SoverixCaseListQuery. */
interface CaseQuery {
	before?: number;
	user_id?: string;
	actor_id?: string;
	kind?: SoverixCaseKind;
	from?: string;
}

export const AutomationApi = {
	config: async () =>
		(
			await http.get<{
				enabled: boolean;
				word_filter?: boolean;
				auto_role?: boolean;
				protection?: boolean;
				case_log?: boolean;
				sender?: SoverixAutomationSender | null;
			}>('/soverix/automation/config')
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
	caseAccess: async (guildId: string) =>
		(await http.get<SoverixCaseAccessResponse>(`${casesPath(guildId)}/access`)).body,
	caseSettings: async (guildId: string) =>
		(await http.get<SoverixCaseSettingsResponse>(`${casesPath(guildId)}/settings`)).body,
	saveCaseSettings: async (guildId: string, body: SoverixCaseSettingsBody) =>
		(await http.put<SoverixCaseSettingsResponse>(`${casesPath(guildId)}/settings`, {body})).body,
	cases: async (guildId: string, query: CaseQuery) =>
		(await http.get<SoverixCasePage>(casesPath(guildId), {query: {...query}})).body,
	caseSummary: async (guildId: string, userId: string) =>
		(await http.get<SoverixCaseSummary>(`${casesPath(guildId)}/members/${userId}`)).body,
	warnPreview: async (guildId: string, userId: string, message: CaseMessage | null) =>
		(
			await http.get<SoverixCaseWarnPreview>(`${casesPath(guildId)}/members/${userId}/warnings/preview`, {
				query: {...message},
			})
		).body,
	warnMember: async (
		guildId: string,
		userId: string,
		body: {reason: string; counts: boolean; notify: boolean; message?: CaseMessage & {quote: boolean}},
	) => (await http.post<SoverixCaseWarnResponse>(`${casesPath(guildId)}/members/${userId}/warnings`, {body})).body,
	addCaseNote: async (guildId: string, userId: string, text: string) =>
		(await http.post<SoverixCase>(`${casesPath(guildId)}/members/${userId}/notes`, {body: {text}})).body,
	editCase: async (guildId: string, number: number, text: string) =>
		(await http.patch<SoverixCase>(`${casesPath(guildId)}/${number}`, {body: {text}})).body,
	voidCase: async (guildId: string, number: number) =>
		(await http.delete<SoverixCaseVoidResponse>(`${casesPath(guildId)}/${number}`)).body,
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
	[SoverixCaseErrorCodes.FEATURE_DISABLED]: 'casesErrorDisabled',
	[SoverixCaseErrorCodes.MESSAGE_UNAVAILABLE]: 'casesErrorMessage',
	[SoverixCaseErrorCodes.NOT_ENABLED]: 'casesErrorNotEnabled',
	[SoverixCaseErrorCodes.NOT_EDITABLE]: 'casesErrorVoided',
	[SoverixCaseErrorCodes.NOT_VOIDABLE]: 'casesErrorVoided',
	[SoverixCaseErrorCodes.RETENTION_FORBIDDEN]: 'casesRetentionLocked',
	[SoverixCaseErrorCodes.ROLE_FORBIDDEN]: 'casesErrorRole',
	[SoverixCaseErrorCodes.ROLE_INVALID]: 'casesErrorRole',
	[SoverixCaseErrorCodes.TARGET_FORBIDDEN]: 'casesErrorTarget',
	[SoverixCaseErrorCodes.TARGET_INVALID]: 'casesErrorBot',
	[SoverixCaseErrorCodes.TEXT_BLOCKED]: 'casesErrorText',
	[SoverixCaseErrorCodes.UNKNOWN_CASE]: 'casesErrorUnknown',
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
