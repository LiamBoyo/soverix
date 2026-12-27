// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SoverixAutomationErrorCodes,
	type SoverixAutomationModule,
} from '@fluxer/constants/src/SoverixAutomationConstants';
import {FluxerError} from '@fluxer/errors/src/FluxerError';
import type {SoverixAutomationSenderProblem} from '@fluxer/schema/src/domains/guild/SoverixAutomationSchemas';

/* The web client translates these by code. The English message is for API users. */

export const automationDisabledError = () =>
	new FluxerError({
		status: 403,
		code: SoverixAutomationErrorCodes.FEATURE_DISABLED,
		message: 'Community automation is turned off on this instance.',
	});

const SENDER_PROBLEMS: Record<SoverixAutomationSenderProblem, string> = {
	missing: 'There is no bot with this ID.',
	deleted: 'This account is deleted.',
	disabled: 'This account is disabled or limited.',
	not_system: 'This account is not a bot with system status. Set the system status on its user page first.',
};

/** Only staff sees this, in the Admin Panel. */
export const automationSenderError = (problem: SoverixAutomationSenderProblem) =>
	new FluxerError({
		status: 400,
		code: SoverixAutomationErrorCodes.SENDER_INVALID,
		message: SENDER_PROBLEMS[problem],
		data: {problem},
	});

export const automationIncompleteError = (module: SoverixAutomationModule) =>
	new FluxerError({
		status: 400,
		code: SoverixAutomationErrorCodes.INCOMPLETE,
		message: 'Choose a channel and write a text before turning this on.',
		data: {module},
	});

export const automationChannelUnavailableError = (module: SoverixAutomationModule) =>
	new FluxerError({
		status: 400,
		code: SoverixAutomationErrorCodes.CHANNEL_UNAVAILABLE,
		message: 'Soverix cannot write to this channel. Choose a text or announcement channel of this community.',
		data: {module},
	});

export const automationChannelForbiddenError = (module: SoverixAutomationModule) =>
	new FluxerError({
		status: 403,
		code: SoverixAutomationErrorCodes.CHANNEL_FORBIDDEN,
		message: 'You can only choose a channel you can see and write to yourself.',
		data: {module},
	});

export const automationLinkUnavailableError = (module: SoverixAutomationModule, channelId: string) =>
	new FluxerError({
		status: 400,
		code: SoverixAutomationErrorCodes.LINK_UNAVAILABLE,
		message: 'The text links to a channel that is not in this community.',
		data: {module, channel_id: channelId},
	});
