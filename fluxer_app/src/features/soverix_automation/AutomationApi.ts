// SPDX-License-Identifier: AGPL-3.0-or-later

import {http} from '@app/features/platform/transport/RestTransport';
import {failureCode} from '@app/features/platform/utils/ResponseInspection';
import {type AutomationTextKey, automationText} from '@app/features/soverix_automation/AutomationMessages';
import {APIErrorCodes} from '@fluxer/constants/src/ApiErrorCodes';
import {SoverixAutomationErrorCodes} from '@fluxer/constants/src/SoverixAutomationConstants';
import type {
	SoverixAutomationSettingsResponse,
	SoverixAutomationTestBody,
	SoverixAutomationTestResponse,
	SoverixAutomationUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixAutomationSchemas';

const guildPath = (guildId: string) => `/guilds/${guildId}/soverix-automation`;

export const AutomationApi = {
	config: async () => (await http.get<{enabled: boolean}>('/soverix/automation/config')).body,
	settings: async (guildId: string) => (await http.get<SoverixAutomationSettingsResponse>(guildPath(guildId))).body,
	save: async (guildId: string, body: SoverixAutomationUpdateBody) =>
		(await http.put<SoverixAutomationSettingsResponse>(guildPath(guildId), {body})).body,
	sendTest: async (guildId: string, body: SoverixAutomationTestBody) =>
		(await http.post<SoverixAutomationTestResponse>(`${guildPath(guildId)}/test`, {body})).body.message_id,
	deleteTest: async (guildId: string, messageId: string) => {
		await http.delete(`${guildPath(guildId)}/test/${messageId}`);
	},
};

const ERROR_TEXT: Readonly<Record<string, AutomationTextKey>> = {
	[APIErrorCodes.CONTENT_BLOCKED]: 'errorBlocked',
	[SoverixAutomationErrorCodes.CHANNEL_FORBIDDEN]: 'errorChannelForbidden',
	[SoverixAutomationErrorCodes.CHANNEL_UNAVAILABLE]: 'errorChannelUnavailable',
	[SoverixAutomationErrorCodes.FEATURE_DISABLED]: 'errorDisabled',
	[SoverixAutomationErrorCodes.INCOMPLETE]: 'errorIncomplete',
	[SoverixAutomationErrorCodes.LINK_UNAVAILABLE]: 'errorLinkUnavailable',
};

export function automationErrorText(error: unknown): string {
	return automationText(ERROR_TEXT[failureCode(error) ?? ''] ?? 'errorGeneric');
}
