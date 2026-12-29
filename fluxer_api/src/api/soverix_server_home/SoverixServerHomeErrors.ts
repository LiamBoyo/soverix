// SPDX-License-Identifier: AGPL-3.0-or-later

import {SOVERIX_HOME_COVER_MIN_WIDTH, SoverixHomeErrorCodes} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {FluxerError} from '@fluxer/errors/src/FluxerError';

/* The web client translates these by code. The English message is for API users. */

export const homeDisabledError = () =>
	new FluxerError({
		status: 403,
		code: SoverixHomeErrorCodes.FEATURE_DISABLED,
		message: 'Community home pages are turned off on this instance.',
	});

export const homeNotAvailableError = () =>
	new FluxerError({
		status: 404,
		code: SoverixHomeErrorCodes.NOT_AVAILABLE,
		message: 'This community does not show this on its home page.',
	});

export const homeRoleUnavailableError = () =>
	new FluxerError({
		status: 400,
		code: SoverixHomeErrorCodes.ROLE_UNAVAILABLE,
		message: 'Choose a role of this community that is not managed by an app.',
	});

export const homeLinkNotHttpsError = (link: string) =>
	new FluxerError({
		status: 400,
		code: SoverixHomeErrorCodes.LINK_NOT_HTTPS,
		message: 'Only links that start with https:// are allowed.',
		data: {link},
	});

export const homeChannelUnavailableError = (channelId: string) =>
	new FluxerError({
		status: 400,
		code: SoverixHomeErrorCodes.CHANNEL_UNAVAILABLE,
		message: 'Choose a channel of this community that you can see.',
		data: {channel_id: channelId},
	});

export const homeCoverUnusableError = () =>
	new FluxerError({
		status: 400,
		code: SoverixHomeErrorCodes.COVER_UNUSABLE,
		message: `Use a PNG, JPG, WebP or AVIF image up to 8 MB that is at least ${SOVERIX_HOME_COVER_MIN_WIDTH} pixels wide.`,
	});

export const homeTeamMemberUnavailableError = (userId: string) =>
	new FluxerError({
		status: 400,
		code: SoverixHomeErrorCodes.TEAM_MEMBER_UNAVAILABLE,
		message: 'This member cannot be shown in the team.',
		data: {user_id: userId},
	});

export const homeTitleReservedError = (title: string) =>
	new FluxerError({
		status: 400,
		code: SoverixHomeErrorCodes.TITLE_RESERVED,
		message: 'This title contains a name that is reserved on this instance.',
		data: {title},
	});

export const homeProfileOtherSiteError = (link: string) =>
	new FluxerError({
		status: 400,
		code: SoverixHomeErrorCodes.PROFILE_OTHER_SITE,
		message: 'This address does not belong to the chosen site.',
		data: {link},
	});
