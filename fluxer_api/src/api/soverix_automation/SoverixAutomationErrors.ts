// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SoverixAutomationErrorCodes,
	type SoverixAutomationModule,
} from '@fluxer/constants/src/SoverixAutomationConstants';
import {FluxerError} from '@fluxer/errors/src/FluxerError';

/* The web client translates these by code. The English message is for API users. */

export const automationDisabledError = () =>
	new FluxerError({
		status: 403,
		code: SoverixAutomationErrorCodes.FEATURE_DISABLED,
		message: 'Community automation is turned off on this instance.',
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
