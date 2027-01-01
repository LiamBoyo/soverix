// SPDX-License-Identifier: AGPL-3.0-or-later

import {Config} from '@app/api/Config';
import {readReportedClientRuntime} from '@app/api/utils/SessionClientIdentity';
import {APIErrorCodes} from '@fluxer/constants/src/ApiErrorCodes';
import {Headers} from '@fluxer/constants/src/Headers';
import {SoverixOnboardingErrorCodes} from '@fluxer/constants/src/SoverixOnboardingConstants';
import {
	SoverixProtectionErrorCodes,
	type SoverixProtectionRule,
} from '@fluxer/constants/src/SoverixProtectionConstants';
import {SoverixWordFilterErrorCodes, splitSoverixMinutes} from '@fluxer/constants/src/SoverixWordFilterConstants';
import {createJsonErrorResponse} from '@fluxer/errors/src/error_handling/ErrorResponse';
import {FluxerError} from '@fluxer/errors/src/FluxerError';
import {parseAcceptLanguage} from '@fluxer/i18n/src/locale/resolution/AcceptLanguageNegotiation';
import type {Context} from 'hono';

/*
 * What the official mobile app shows when Soverix stops something. The app does not know our error codes: it would say
 * that something went wrong and to try again, and with the word filter every try earns another warning.
 *
 * It shows the message of the server for the two codes of an account with limits, and offers no second try then. They
 * change nothing else in the app: its banner about limits comes from the user, not from an error.
 */

/** A message: our text appears in the channel as a note. An edit or a vote: in a window. */
const MESSAGE_CODE = APIErrorCodes.ACCOUNT_LIMITED;
/** Joining, and beginning a conversation. The title of the window fits these two better. */
const START_CODE = APIErrorCodes.NEW_CONVERSATIONS_LIMITED;

const UNITS = {
	en: {minute: ['minute', 'minutes'], hour: ['hour', 'hours'], day: ['day', 'days']},
	hu: {minute: ['perc', 'perc'], hour: ['óra', 'óra'], day: ['nap', 'nap']},
} as const;

const TEXTS = {
	en: {
		rules: (url: string) =>
			`Accept the rules of this community first. The app cannot show them yet: open ${url} in a browser, sign in and choose the community.`,
		rulesDirect: (url: string) =>
			`You can write to this person once you accept the rules of the community you share. Open ${url} in a browser, sign in and choose the community.`,
		words: 'Your message contains a forbidden expression.',
		nickname: 'This nickname contains a forbidden expression. Choose another one.',
		thread: 'The title contains a forbidden expression. Choose another one.',
		flood: 'You are sending messages too quickly. Wait a little.',
		repeat: 'You sent the same message too many times.',
		mentions: 'Your message mentions too many members or roles.',
		invites: 'Invites to other communities are not allowed here.',
		pages: 'Your message contains a link that is not allowed here.',
		notSent: 'It was not sent. Do not send it again unchanged.',
		notSaved: 'The change was not saved.',
		warning: 'You got a warning',
		timeout: 'You are timed out. Length:',
	},
	hu: {
		rules: (url: string) =>
			`Előbb fogadd el a közösség szabályzatát. Az alkalmazás ezt még nem tudja megmutatni: nyisd meg böngészőben a ${url} címet, lépj be, és válaszd ki a közösséget.`,
		rulesDirect: (url: string) =>
			`Akkor írhatsz neki, ha elfogadtad a közös közösségetek szabályzatát. Nyisd meg böngészőben a ${url} címet, lépj be, és válaszd ki a közösséget.`,
		words: 'Az üzeneted tiltott kifejezést tartalmaz.',
		nickname: 'Ez a becenév tiltott kifejezést tartalmaz. Válassz másikat.',
		thread: 'A cím tiltott kifejezést tartalmaz. Válassz másikat.',
		flood: 'Túl gyorsan küldöd az üzeneteket. Várj egy kicsit.',
		repeat: 'Túl sokszor küldted el ugyanazt az üzenetet.',
		mentions: 'Az üzeneted túl sok tagot vagy rangot említ.',
		invites: 'Itt nem engedélyezettek más közösségek meghívói.',
		pages: 'Az üzeneted itt nem engedélyezett linket tartalmaz.',
		notSent: 'Nem lett elküldve. Ne küldd el újra változtatás nélkül.',
		notSaved: 'A módosítás nem lett elmentve.',
		warning: 'Figyelmeztetést kaptál',
		timeout: 'Ideiglenes korlátozást kaptál. Hossza:',
	},
} as const satisfies Record<'en' | 'hu', Record<string, unknown>>;

type Language = keyof typeof TEXTS;

/** Our own app will send its capabilities, like the web client does. Then it gets the real codes. */
export function isOfficialMobileApp(ctx: Context): boolean {
	return (
		ctx.req.header(Headers.X_FLUXER_CAPABILITIES) === undefined &&
		readReportedClientRuntime(ctx.req.header('x-fluxer-client-properties') ?? null) === 'flutter'
	);
}

/** The code with which the app shows the text about an application. */
export const mobileAppJoinCode = START_CODE;

/** Anything else, like a reaction or a thread, already shows the message of a code that the app does not know. */
function codeFor(method: string, path: string, code: string): string {
	if (method === 'POST' && /\/users\/@me\/channels\/?$/u.test(path)) return START_CODE;
	if (/\/channels\/\d+\/messages(?:\/\d+)?\/?$/u.test(path) && (method === 'POST' || method === 'PATCH')) {
		return MESSAGE_CODE;
	}
	return /\/channels\/\d+\/polls\//u.test(path) ? MESSAGE_CODE : code;
}

/** What the member got for the message. Numbers only, the error has them for the web client. */
function punishmentText(language: Language, data: Record<string, unknown>): string | null {
	const texts = TEXTS[language];
	const {warnings, warning_limit: limit, timeout_minutes: minutes} = data;
	if (typeof minutes === 'number') {
		const {count, unit} = splitSoverixMinutes(minutes);
		return `${texts.timeout} ${count} ${UNITS[language][unit][count === 1 ? 0 : 1]}.`;
	}
	if (typeof warnings !== 'number') return null;
	return `${texts.warning}${typeof limit === 'number' ? ` (${warnings}/${limit})` : ''}.`;
}

function textFor(error: FluxerError, language: Language, method: string): string | null {
	const texts = TEXTS[language];
	const data: Record<string, unknown> = error.data ?? {};
	if (error.code === SoverixOnboardingErrorCodes.RULES_REQUIRED) {
		return texts[data.place === 'direct_message' ? 'rulesDirect' : 'rules'](
			Config.endpoints.webApp.replace(/\/$/u, ''),
		);
	}
	const isWords = error.code === SoverixWordFilterErrorCodes.BLOCKED;
	if (isWords && (data.place === 'nickname' || data.place === 'thread')) {
		return [texts[data.place], punishmentText(language, data)].filter(Boolean).join(' ');
	}
	if (!isWords && error.code !== SoverixProtectionErrorCodes.BLOCKED) return null;
	const reason = isWords ? texts.words : texts[data.rule as SoverixProtectionRule];
	const result = method === 'PATCH' ? texts.notSaved : texts.notSent;
	return [reason, result, punishmentText(language, data)].filter(Boolean).join(' ');
}

/** Called by the error handler of the API for every error. null: the usual answer. */
export function answerSoverixMobileApp(error: Error, ctx: Context): Response | null {
	if (!(error instanceof FluxerError) || !isOfficialMobileApp(ctx)) return null;
	const locale: string = ctx.get('requestLocale') ?? parseAcceptLanguage(ctx.req.header('accept-language'));
	const message = textFor(error, locale.toLowerCase().startsWith('hu') ? 'hu' : 'en', ctx.req.method);
	if (message === null) return null;
	return createJsonErrorResponse({
		status: error.status,
		code: codeFor(ctx.req.method, ctx.req.path, error.code),
		message,
		data: error.data,
	});
}
