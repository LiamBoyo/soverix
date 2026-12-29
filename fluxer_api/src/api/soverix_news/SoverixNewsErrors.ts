// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SOVERIX_NEWS_COVER_MIN_WIDTH,
	SOVERIX_NEWS_ENTRIES_MAX,
	SoverixNewsErrorCodes,
} from '@fluxer/constants/src/SoverixNewsConstants';
import {FluxerError} from '@fluxer/errors/src/FluxerError';

/* The web client translates these by code. The English message is for the admin panel and for API users. */

export const newsDisabledError = () =>
	new FluxerError({
		status: 403,
		code: SoverixNewsErrorCodes.FEATURE_DISABLED,
		message: "What's New is turned off on this instance.",
	});

export const newsStaffOnlyError = () =>
	new FluxerError({status: 403, code: SoverixNewsErrorCodes.STAFF_ONLY, message: 'Only staff can see the drafts.'});

export const newsUnknownEntryError = () =>
	new FluxerError({status: 404, code: SoverixNewsErrorCodes.UNKNOWN_ENTRY, message: 'This entry does not exist.'});

export const newsTooManyEntriesError = () =>
	new FluxerError({
		status: 400,
		code: SoverixNewsErrorCodes.TOO_MANY_ENTRIES,
		message: `There are ${SOVERIX_NEWS_ENTRIES_MAX} entries already. Delete an old one first.`,
	});

export const newsNoSectionsError = () =>
	new FluxerError({
		status: 400,
		code: SoverixNewsErrorCodes.NO_SECTIONS,
		message: 'A published entry needs at least one section.',
	});

export const newsCoverUnusableError = () =>
	new FluxerError({
		status: 400,
		code: SoverixNewsErrorCodes.COVER_UNUSABLE,
		message: `Use a PNG, JPG, WebP, GIF or AVIF image up to 8 MB that is at least ${SOVERIX_NEWS_COVER_MIN_WIDTH} pixels wide.`,
	});

export const newsBusyError = () =>
	new FluxerError({status: 409, code: SoverixNewsErrorCodes.BUSY, message: 'Try again in a moment.'});
