// SPDX-License-Identifier: AGPL-3.0-or-later

import {afterAll, beforeAll, beforeEach, describe, expect, test} from 'vitest';
import {CLIENT_IP_HEADER_VALUE, createHarness, type Harness, users} from './support/Harness.ts';

// The Fluxer API (trust_client_ip_header=true) rejects requests without the client IP header, so
// Social forwards the header the edge gave it, unchanged, instead of calling as itself.
describe('client IP forwarding (default x-forwarded-for)', () => {
	let h: Harness;
	beforeAll(async () => {
		h = await createHarness();
	});
	afterAll(async () => {
		await h.db.close();
	});
	beforeEach(() => {
		h.fluxer.clientIps.length = 0;
	});

	test('both Fluxer calls carry the incoming header value unchanged', async () => {
		const {a} = users(h, ['a']);
		expect((await h.json(a.token, 'GET', '/v1/feed')).status).toBe(200);
		expect(h.fluxer.clientIps).toEqual([CLIENT_IP_HEADER_VALUE, CLIENT_IP_HEADER_VALUE]);
	});

	test('each request forwards its own IP, not a cached one', async () => {
		const {a, b} = users(h, ['a', 'b']);
		await h.call(a.token, 'GET', '/v1/feed', undefined, {'X-Forwarded-For': '198.51.100.1'});
		await h.call(b.token, 'GET', '/v1/feed', undefined, {'X-Forwarded-For': '198.51.100.2'});
		expect(h.fluxer.clientIps).toEqual(['198.51.100.1', '198.51.100.1', '198.51.100.2', '198.51.100.2']);
	});

	test('without the header Social does not call Fluxer and answers CLIENT_IP_MISSING', async () => {
		const {a} = users(h, ['a']);
		const calls = h.fluxer.currentUserCalls;
		const response = await h.call(a.token, 'GET', '/v1/feed', undefined, {'x-forwarded-for': ''});
		expect(response.status).toBe(502);
		expect(((await response.json()) as {code: string}).code).toBe('CLIENT_IP_MISSING');
		expect(h.fluxer.currentUserCalls).toBe(calls);
	});

	test('a missing token is still a plain 401, checked before the IP', async () => {
		const response = await h.call(null, 'GET', '/v1/feed', undefined, {'x-forwarded-for': ''});
		expect(response.status).toBe(401);
	});

	test('an oversized header is rejected without calling Fluxer', async () => {
		const {a} = users(h, ['a']);
		const calls = h.fluxer.currentUserCalls;
		const response = await h.call(a.token, 'GET', '/v1/feed', undefined, {'x-forwarded-for': '1'.repeat(600)});
		expect(response.status).toBe(400);
		expect(h.fluxer.currentUserCalls).toBe(calls);
	});
});

describe('client IP forwarding with a custom header name', () => {
	let h: Harness;
	beforeAll(async () => {
		h = await createHarness({SOCIAL_CLIENT_IP_HEADER: 'CF-Connecting-IP'});
	});
	afterAll(async () => {
		await h.db.close();
	});

	test('the configured header is read and forwarded; x-forwarded-for alone is not enough', async () => {
		const {a} = users(h, ['a']);
		await h.call(a.token, 'GET', '/v1/feed', undefined, {'CF-Connecting-IP': '198.51.100.9'});
		expect(h.fluxer.clientIps.at(-1)).toBe('198.51.100.9');
		const onlyXff = await h.call(a.token, 'GET', '/v1/feed', undefined, {
			'cf-connecting-ip': '',
			'X-Forwarded-For': '198.51.100.9',
		});
		expect(((await onlyXff.json()) as {code: string}).code).toBe('CLIENT_IP_MISSING');
	});
});
