// SPDX-License-Identifier: AGPL-3.0-or-later

import {afterAll, beforeAll, describe, expect, test} from 'vitest';
import {createHarness, type Harness, users} from './support/Harness.ts';

const BETA_A = '700000000000000001';
const BETA_B = '700000000000000002';
const OUTSIDER = '700000000000000003';

describe('closed beta (SOCIAL_BETA_USER_IDS set)', () => {
	let h: Harness;
	let tokens: Record<'a' | 'b' | 'outsider' | 'bot', string>;
	beforeAll(async () => {
		h = await createHarness({SOCIAL_BETA_USER_IDS: ` ${BETA_A}, ${BETA_B}\n`});
		tokens = {
			a: h.fluxer.addUser(BETA_A),
			b: h.fluxer.addUser(BETA_B),
			outsider: h.fluxer.addUser(OUTSIDER),
			bot: h.fluxer.addUser('700000000000000004', {bot: true}),
		};
	});
	afterAll(async () => {
		await h.db.close();
	});

	test('/config tells each user whether Social is enabled for them', async () => {
		const forA = await h.call(tokens.a, 'GET', '/v1/config');
		expect(forA.headers.get('Cache-Control')).toBe('private, no-store');
		expect(forA.headers.get('Vary')).toContain('Authorization');
		expect(await forA.json()).toMatchObject({enabled: true, beta: true, post_max_length: 2000});
		expect((await h.json(tokens.outsider, 'GET', '/v1/config')).body).toMatchObject({enabled: false, beta: true});
		expect((await h.json(tokens.bot, 'GET', '/v1/config')).body).toMatchObject({enabled: false, beta: true});
		expect((await h.json('nope', 'GET', '/v1/config')).body).toMatchObject({enabled: false, beta: true});
		expect((await h.json(null, 'GET', '/v1/config')).body).toMatchObject({enabled: false, beta: true});
	});

	test('beta users can use the API, others get SOCIAL_NOT_ENABLED', async () => {
		h.fluxer.befriend(BETA_A, OUTSIDER);
		const created = await h.json(tokens.a, 'POST', '/v1/posts', {body: 'beta'});
		expect(created.status).toBe(201);
		expect((await h.json(tokens.b, 'GET', '/v1/feed')).status).toBe(200);

		const relationshipCalls = h.fluxer.relationshipCalls;
		for (const [method, path] of [
			['GET', '/v1/feed'],
			['GET', `/v1/posts/${created.body.id}`],
			['PUT', `/v1/posts/${created.body.id}/like`],
			['GET', `/v1/users/${BETA_A}/posts`],
		] as const) {
			const response = await h.json(tokens.outsider, method, path);
			expect(response.status).toBe(403);
			expect(response.body.code).toBe('SOCIAL_NOT_ENABLED');
		}
		// Rejected before relationships are loaded, so no block snapshot is written for outsiders.
		expect(h.fluxer.relationshipCalls).toBe(relationshipCalls);
		expect((await h.json(null, 'GET', '/v1/feed')).status).toBe(401);
		expect((await h.json(tokens.bot, 'GET', '/v1/feed')).body.code).toBe('BOTS_NOT_ALLOWED');
	});
});

describe('open (SOCIAL_BETA_USER_IDS empty)', () => {
	let h: Harness;
	beforeAll(async () => {
		h = await createHarness({SOCIAL_BETA_USER_IDS: ''});
	});
	afterAll(async () => {
		await h.db.close();
	});

	test('everyone is enabled and /config needs no Fluxer lookup', async () => {
		const {a} = users(h, ['a']);
		const calls = h.fluxer.currentUserCalls;
		expect((await h.json(a.token, 'GET', '/v1/config')).body).toMatchObject({enabled: true, beta: false});
		expect((await h.json(null, 'GET', '/v1/config')).body).toMatchObject({enabled: true, beta: false});
		expect(h.fluxer.currentUserCalls).toBe(calls);
		expect((await h.json(a.token, 'GET', '/v1/feed')).status).toBe(200);
	});
});
