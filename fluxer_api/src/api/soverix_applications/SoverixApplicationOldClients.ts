// SPDX-License-Identifier: AGPL-3.0-or-later

import {Config} from '@app/api/Config';
import {isOfficialMobileApp, mobileAppJoinCode} from '@app/api/soverix_mobile_app/SoverixMobileAppErrors';
import {Headers} from '@fluxer/constants/src/Headers';
import {
	SoverixApplicationErrorCodes as Codes,
	SOVERIX_APPLICATIONS_CAPABILITY,
} from '@fluxer/constants/src/SoverixApplicationConstants';
import {createJsonErrorResponse} from '@fluxer/errors/src/error_handling/ErrorResponse';
import {FluxerError} from '@fluxer/errors/src/FluxerError';
import {parseAcceptLanguage} from '@fluxer/i18n/src/locale/resolution/AcceptLanguageNegotiation';
import type {Context} from 'hono';

/*
 * A join that needs an application, as somebody without the form learns it: in their language, with the address that
 * opens it in a browser. The offer that was kept for them gives them the form there.
 */

/**
 * The web and desktop clients of before show a message of the server for this code only. For any code they do not know
 * they say that something went wrong and to try again later, which would send people away for no reason.
 */
const SHOWN_CODE = 'ACCOUNT_LIMITED';

const TEXTS = {
	en: {
		[Codes.REQUIRED]: (url: string) =>
			`You have to apply before you can join this community. Open this address in a browser and fill in the form: ${url}`,
		[Codes.PAUSED]: (url: string) =>
			`You can only join this community with an application, and it does not take any at the moment. Try again later in a browser: ${url}`,
	},
	hu: {
		[Codes.REQUIRED]: (url: string) =>
			`Erre a szerverre jelentkezni kell, mielőtt beléphetsz. Nyisd meg ezt a címet böngészőben, és töltsd ki az űrlapot: ${url}`,
		[Codes.PAUSED]: (url: string) =>
			`Erre a szerverre csak jelentkezéssel lehet belépni, és most nem fogadnak jelentkezést. Próbáld meg később böngészőben: ${url}`,
	},
} as const;

const webApp = () => Config.endpoints.webApp.replace(/\/$/u, '');

/** Where applicants find the form of a community, and their application there. */
export const soverixApplicationUrl = (guildId: string): string => `${webApp()}/apply/${guildId}`;

export const soverixReviewUrl = (guildId: string): string => `${webApp()}/channels/${guildId}/applications`;

const isStoppedJoin = (code: string): code is keyof (typeof TEXTS)['en'] => code in TEXTS.en;

/**
 * Called by the error handler of the API for every error. null: the usual answer. The answer is written here and not
 * by another error: the handler would put its own translation in the place of our text.
 */
export function answerSoverixOldClient(error: Error, ctx: Context): Response | null {
	if (!(error instanceof FluxerError) || !isStoppedJoin(error.code)) return null;
	const capabilities = ctx.req.header(Headers.X_FLUXER_CAPABILITIES);
	const known = (capabilities ?? '').split(',').map((capability) => capability.trim());
	if (known.includes(SOVERIX_APPLICATIONS_CAPABILITY)) return null;
	const locale: string = ctx.get('requestLocale') ?? parseAcceptLanguage(ctx.req.header('accept-language'));
	const url = soverixApplicationUrl(String(error.data?.guild_id));
	// Only those clients send the header without our word in it. Everyone else but the official app gets the real code.
	const otherCode = isOfficialMobileApp(ctx) ? mobileAppJoinCode : error.code;
	const code = capabilities === undefined ? otherCode : SHOWN_CODE;
	return createJsonErrorResponse({
		status: error.status,
		code,
		message: TEXTS[locale.toLowerCase().startsWith('hu') ? 'hu' : 'en'][error.code](url),
		data: {...error.data, application_url: url},
	});
}
