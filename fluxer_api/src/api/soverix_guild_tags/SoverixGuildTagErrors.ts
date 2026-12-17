// SPDX-License-Identifier: AGPL-3.0-or-later

import {SoverixGuildTagErrorCodes} from '@fluxer/constants/src/SoverixGuildTagConstants';
import {FluxerError} from '@fluxer/errors/src/FluxerError';

/* The web client translates these by code. The English message is for API users. */

export const guildTagsDisabledError = () =>
	new FluxerError({
		status: 403,
		code: SoverixGuildTagErrorCodes.FEATURE_DISABLED,
		message: 'Server tags are turned off on this instance.',
	});

export const guildTagBlockedError = () =>
	new FluxerError({
		status: 400,
		code: SoverixGuildTagErrorCodes.BLOCKED,
		message: 'This server tag is reserved or not allowed.',
	});

export const guildTagCooldownError = (nextChangeAt: Date) =>
	new FluxerError({
		status: 400,
		code: SoverixGuildTagErrorCodes.COOLDOWN,
		message: 'The server tag can be changed once every 24 hours.',
		data: {next_change_at: nextChangeAt.toISOString()},
	});

export const guildTagStaffDisabledError = () =>
	new FluxerError({
		status: 403,
		code: SoverixGuildTagErrorCodes.STAFF_DISABLED,
		message: 'Staff disabled the tag of this server.',
	});

export const guildTagUnavailableError = () =>
	new FluxerError({
		status: 404,
		code: SoverixGuildTagErrorCodes.UNAVAILABLE,
		message: 'This server has no active tag.',
	});

export const guildTagAlreadyGivenError = (tag: string, guildId: string) =>
	new FluxerError({
		status: 409,
		code: SoverixGuildTagErrorCodes.ALREADY_GIVEN,
		message: `The reserved tag ${tag} already belongs to guild ${guildId}. Take it back or disable it there first.`,
		data: {guild_id: guildId},
	});

export const guildTagIconUnavailableError = () =>
	new FluxerError({
		status: 404,
		code: SoverixGuildTagErrorCodes.ICON_UNAVAILABLE,
		message: 'This icon, color variant or category no longer exists.',
	});

export const guildTagIconCategoryInUseError = () =>
	new FluxerError({
		status: 409,
		code: SoverixGuildTagErrorCodes.ICON_CATEGORY_IN_USE,
		message: 'Move or delete the icons of this category first.',
	});

export const guildTagIconLimitError = (what: string, max: number) =>
	new FluxerError({
		status: 400,
		code: SoverixGuildTagErrorCodes.ICON_LIMIT,
		message: `There can be at most ${max} ${what}.`,
	});
