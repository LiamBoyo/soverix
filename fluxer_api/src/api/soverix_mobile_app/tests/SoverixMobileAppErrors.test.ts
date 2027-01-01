// SPDX-License-Identifier: AGPL-3.0-or-later

import {Config} from '@app/api/Config';
import {SoverixProtectionBlockedError} from '@app/api/soverix_automation/SoverixProtectionErrors';
import {SoverixWordFilterBlockedError} from '@app/api/soverix_automation/SoverixWordFilterErrors';
import {answerSoverixMobileApp} from '@app/api/soverix_mobile_app/SoverixMobileAppErrors';
import {rulesRequiredError} from '@app/api/soverix_onboarding/SoverixOnboardingErrors';
import {SOVERIX_PROTECTION_RULES} from '@fluxer/constants/src/SoverixProtectionConstants';
import {Hono} from 'hono';
import {describe, expect, test} from 'vitest';

const properties = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');
const APP = {
	'x-fluxer-client-properties': properties({client_runtime: 'flutter', browser: 'fluxer', client_platform: 'android'}),
};
const SEND = '/v1/channels/123/messages';
const EDIT = '/v1/channels/123/messages/456';

interface Answer {
	code: string;
	message: string;
	[key: string]: unknown;
}

/** null: the usual error handler answers. */
async function answer(
	error: Error,
	{path = SEND, method = 'POST', headers = APP as Record<string, string>, language = 'en-US'} = {},
): Promise<(Answer & {status: number}) | null> {
	const app = new Hono();
	app.all('*', () => {
		throw error;
	});
	app.onError((thrown, ctx) => answerSoverixMobileApp(thrown, ctx) ?? ctx.body(null, 204));
	const response = await app.request(path, {method, headers: {'accept-language': language, ...headers}});
	return response.status === 204 ? null : {...((await response.json()) as Answer), status: response.status};
}

const words = (outcome: Record<string, unknown> | null = null, place: string | null = null) =>
	new SoverixWordFilterBlockedError(outcome as never, place as never);
const WARNED = {warnings: 2, warning_limit: 3, timeout: null, timeout_minutes: 60};
const TIMED_OUT = {warnings: 3, warning_limit: 3, timeout: 'applied', timeout_minutes: 60};

describe('What the official mobile app gets', () => {
	test('a stopped message has a code without a second try, and says what the member got', async () => {
		expect(await answer(words(WARNED))).toMatchObject({
			status: 403,
			code: 'ACCOUNT_LIMITED',
			message:
				'Your message contains a forbidden expression. It was not sent. Do not send it again unchanged. You got a warning (2/3).',
		});
		expect((await answer(words(TIMED_OUT), {language: 'hu'}))!.message).toBe(
			'Az \u00fczeneted tiltott kifejez\u00e9st tartalmaz. Nem lett elk\u00fcldve. Ne k\u00fcldd el \u00fajra v\u00e1ltoztat\u00e1s n\u00e9lk\u00fcl. Ideiglenes korl\u00e1toz\u00e1st kapt\u00e1l. Hossza: 60 perc.',
		);
		expect((await answer(words(), {path: EDIT, method: 'PATCH'}))!).toMatchObject({
			code: 'ACCOUNT_LIMITED',
			message: 'Your message contains a forbidden expression. The change was not saved.',
		});
	});

	test('every rule of the message protection has its own reason', async () => {
		const reasons = new Set<string>();
		for (const rule of SOVERIX_PROTECTION_RULES) {
			const result = await answer(new SoverixProtectionBlockedError(rule));
			expect(result).toMatchObject({code: 'ACCOUNT_LIMITED', rule});
			expect(result!.message).not.toContain('undefined');
			reasons.add(result!.message);
		}
		expect(reasons.size).toBe(SOVERIX_PROTECTION_RULES.length);
	});

	test('the rules lead to the browser, in a conversation too', async () => {
		const url = Config.endpoints.webApp.replace(/\/$/u, '');
		expect(await answer(rulesRequiredError())).toMatchObject({
			code: 'ACCOUNT_LIMITED',
			message: expect.stringContaining(`open ${url} in a browser`),
		});
		expect(await answer(rulesRequiredError({place: 'direct_message'}), {path: '/v1/users/@me/channels'})).toMatchObject(
			{
				code: 'NEW_CONVERSATIONS_LIMITED',
				message: expect.stringContaining('You can write to this person'),
			},
		);
	});

	test('where the app shows the message of any code, the real code stays', async () => {
		const reaction = {path: `${EDIT}/reactions/x/@me`, method: 'PUT'};
		expect((await answer(rulesRequiredError(), reaction))!.code).toBe('SOVERIX_RULES_REQUIRED');
		const nickname = {path: '/v1/guilds/1/members/@me', method: 'PATCH'};
		expect(await answer(words(null, 'nickname'), nickname)).toMatchObject({
			code: 'SOVERIX_WORD_FILTER_BLOCKED',
			message: 'This nickname contains a forbidden expression. Choose another one.',
		});
	});

	test('everybody else and every other error get the usual answer', async () => {
		for (const headers of [
			{},
			{'x-fluxer-client-properties': 'not base64 {'},
			{'x-fluxer-client-properties': properties({client_runtime: 'web'})},
			{...APP, 'x-fluxer-capabilities': 'soverix_applications'},
		]) {
			expect(await answer(words(WARNED), {headers: headers as Record<string, string>})).toBeNull();
		}
		expect(await answer(new Error('boom'))).toBeNull();
	});
});
