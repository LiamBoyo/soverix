// SPDX-License-Identifier: AGPL-3.0-or-later

import sharp, {type Sharp} from 'sharp';
import {afterAll, beforeAll, beforeEach, describe, expect, test} from 'vitest';
import {createHarness, type Harness, users} from './support/Harness.ts';

const fromIp = (ip: string) => ({'x-forwarded-for': ip});

describe('negative token cache', () => {
	let h: Harness;
	beforeAll(async () => {
		h = await createHarness({SOCIAL_NEGATIVE_AUTH_CACHE_TTL_SECONDS: '300'});
	});
	afterAll(async () => {
		await h.db.close();
	});

	test('a rejected token is answered from memory until the TTL runs out', async () => {
		const calls = h.fluxer.currentUserCalls;
		for (let i = 0; i < 5; i++) {
			expect((await h.json('token-never-issued', 'GET', '/v1/feed')).status).toBe(401);
		}
		expect(h.fluxer.currentUserCalls).toBe(calls + 1);
		h.clock.now += 301_000;
		expect((await h.json('token-never-issued', 'GET', '/v1/feed')).status).toBe(401);
		expect(h.fluxer.currentUserCalls).toBe(calls + 2);
	});

	test('the public /v1/config shares the cache', async () => {
		const restricted = await createHarness({
			SOCIAL_NEGATIVE_AUTH_CACHE_TTL_SECONDS: '300',
			SOCIAL_BETA_USER_IDS: '1',
		});
		try {
			for (let i = 0; i < 3; i++) {
				const config = await restricted.json('token-never-issued', 'GET', '/v1/config');
				expect(config.status).toBe(200);
				expect(config.body.enabled).toBe(false);
			}
			expect(restricted.fluxer.currentUserCalls).toBe(1);
		} finally {
			await restricted.db.close();
		}
	});

	test('bot tokens are remembered as bots, not as invalid', async () => {
		const id = '200000000000000001';
		const token = h.fluxer.addUser(id, {bot: true});
		const calls = h.fluxer.currentUserCalls;
		for (let i = 0; i < 3; i++) {
			const response = await h.json(token, 'GET', '/v1/feed');
			expect(response.status).toBe(403);
			expect(response.body.code).toBe('BOTS_NOT_ALLOWED');
		}
		expect(h.fluxer.currentUserCalls).toBe(calls + 1);
	});

	test('valid tokens are not affected', async () => {
		const {a} = users(h, ['a']);
		expect((await h.json(a.token, 'GET', '/v1/feed')).status).toBe(200);
		expect((await h.json(a.token, 'GET', '/v1/feed')).status).toBe(200);
	});

	test('the Fluxer 403 (e.g. missing client IP at the API) is not cached as an invalid token', async () => {
		const {a} = users(h, ['a']);
		const original = h.fluxer.getCurrentUser.bind(h.fluxer);
		let refuse = true;
		h.fluxer.getCurrentUser = async (caller) => {
			if (refuse) {
				const {Errors} = await import('../src/Errors.ts');
				throw Errors.fluxerForbidden('CLIENT_IP_REQUIRED');
			}
			return await original(caller);
		};
		try {
			expect((await h.json(a.token, 'GET', '/v1/feed')).status).toBe(403);
			refuse = false;
			expect((await h.json(a.token, 'GET', '/v1/feed')).status).toBe(200);
		} finally {
			h.fluxer.getCurrentUser = original;
		}
	});
});

describe('per-IP token lookups (auth_lookup)', () => {
	let h: Harness;
	beforeAll(async () => {
		h = await createHarness({SOCIAL_RATE_IP_AUTH_LOOKUPS_PER_MINUTE: '3', SOCIAL_AUTH_CACHE_TTL_SECONDS: '60'});
	});
	afterAll(async () => {
		await h.db.close();
	});

	test('random tokens from one IP reach the API at most the limit per minute', async () => {
		const calls = h.fluxer.currentUserCalls;
		for (let i = 0; i < 3; i++) {
			const response = await h.call(`spray-${i}`, 'GET', '/v1/feed', undefined, fromIp('198.51.100.10'));
			expect(response.status).toBe(401);
		}
		const limited = await h.call('spray-3', 'GET', '/v1/feed', undefined, fromIp('198.51.100.10'));
		expect(limited.status).toBe(429);
		expect(limited.headers.get('Retry-After')).toBe('60');
		expect(((await limited.json()) as {code: string}).code).toBe('RATE_LIMITED');
		expect(h.fluxer.currentUserCalls).toBe(calls + 3);

		// Another IP has its own budget.
		expect((await h.call('spray-4', 'GET', '/v1/feed', undefined, fromIp('198.51.100.11'))).status).toBe(401);
		// The same IPv6 /64 is one budget.
		for (let i = 0; i < 3; i++) {
			await h.call(`v6-${i}`, 'GET', '/v1/feed', undefined, fromIp(`2001:db8:5:6::${i + 1}`));
		}
		expect((await h.call('v6-x', 'GET', '/v1/feed', undefined, fromIp('2001:db8:5:6::ff'))).status).toBe(429);

		h.clock.now += 60_000;
		expect((await h.call('spray-5', 'GET', '/v1/feed', undefined, fromIp('198.51.100.10'))).status).toBe(401);
	});

	test('a cached valid token does not use up the budget', async () => {
		const {a} = users(h, ['a']);
		h.clock.now += 60_000;
		for (let i = 0; i < 10; i++) {
			expect((await h.call(a.token, 'GET', '/v1/feed', undefined, fromIp('198.51.100.20'))).status).toBe(200);
		}
	});
});

describe('per-IP request limit (ip_request)', () => {
	let h: Harness;
	beforeAll(async () => {
		h = await createHarness({SOCIAL_RATE_IP_REQUESTS_PER_MINUTE: '5'});
	});
	afterAll(async () => {
		await h.db.close();
	});

	test('every /v1 route counts, also the public ones; health checks and preflights do not', async () => {
		const {a} = users(h, ['a']);
		const ip = fromIp('198.51.100.30');
		expect((await h.call(a.token, 'GET', '/v1/feed', undefined, ip)).status).toBe(200);
		expect((await h.call(null, 'GET', '/v1/config', undefined, ip)).status).toBe(200);
		expect((await h.call(null, 'GET', '/v1/media/123?exp=1&sig=x', undefined, ip)).status).toBe(404);
		expect((await h.call(null, 'GET', '/v1/feed', undefined, ip)).status).toBe(401);
		expect((await h.call(a.token, 'GET', '/v1/feed', undefined, ip)).status).toBe(200);
		const limited = await h.call(a.token, 'GET', '/v1/feed', undefined, ip);
		expect(limited.status).toBe(429);
		expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0);
		expect((await h.call(null, 'GET', '/_health', undefined, ip)).status).toBe(200);
		const preflight = await h.call(null, 'OPTIONS', '/v1/feed', undefined, {
			...ip,
			Origin: 'https://web.soverix.chat',
			'Access-Control-Request-Method': 'GET',
		});
		expect(preflight.status).toBe(204);
		expect((await h.call(a.token, 'GET', '/v1/feed', undefined, fromIp('198.51.100.31'))).status).toBe(200);
		h.clock.now += 60_000;
		expect((await h.call(a.token, 'GET', '/v1/feed', undefined, ip)).status).toBe(200);
	});

	test('requests without a usable IP share one bucket', async () => {
		h.clock.now += 60_000;
		for (const value of ['not-an-ip', 'also not', 'garbage-1', 'garbage-2', 'garbage-3']) {
			expect((await h.call(null, 'GET', '/v1/config', undefined, {'x-forwarded-for': value})).status).toBe(200);
		}
		expect((await h.call(null, 'GET', '/v1/config', undefined, {'x-forwarded-for': 'garbage-4'})).status).toBe(429);
	});
});

describe('image hardening', () => {
	let h: Harness;
	beforeAll(async () => {
		h = await createHarness({
			SOCIAL_MAX_IMAGE_BYTES: String(2 * 1024 * 1024),
			SOCIAL_MAX_IMAGE_INPUT_PIXELS: '1000000',
			SOCIAL_RATE_UPLOADS_PER_HOUR: '1000',
		});
	});
	afterAll(async () => {
		await h.db.close();
	});
	beforeEach(async () => {
		await h.reset();
		h.storage.objects.clear();
	});

	const solid = (width: number, height: number) =>
		sharp({create: {width, height, channels: 3, background: {r: 10, g: 140, b: 90}}});

	test('sharp runs with one thread and without its operation cache', () => {
		expect(sharp.concurrency()).toBe(1);
		const cache = sharp.cache();
		expect(cache.memory.max).toBe(0);
		expect(cache.items.max).toBe(0);
		expect(cache.files.max).toBe(0);
	});

	test('AVIF and HEIF uploads are refused', async () => {
		const {a} = users(h, ['a']);
		const avif = new Uint8Array(await solid(32, 32).avif().toBuffer());
		const heif = new Uint8Array(await solid(32, 32).heif({compression: 'av1'}).toBuffer());
		for (const bytes of [avif, heif]) {
			const upload = await h.upload(a.token, bytes, 'photo.heic');
			expect(upload.status).toBe(415);
			expect(upload.body.code).toBe('UNSUPPORTED_MEDIA');
		}
		expect(h.storage.objects.size).toBe(0);
	});

	test('a file whose magic bytes and decoded format disagree is refused', async () => {
		const {a} = users(h, ['a']);
		const png = new Uint8Array(await solid(16, 16).png().toBuffer());
		// JPEG signature in front of PNG data: sniffed as JPEG, libvips finds no JPEG.
		const forged = new Uint8Array([0xff, 0xd8, 0xff, ...png]);
		expect((await h.upload(a.token, forged)).status).toBe(415);
	});

	test('JPEG, PNG and WebP still work', async () => {
		const {a} = users(h, ['a']);
		for (const encode of [(s: Sharp) => s.jpeg(), (s: Sharp) => s.png(), (s: Sharp) => s.webp()]) {
			const bytes = new Uint8Array(await encode(solid(40, 30)).toBuffer());
			const upload = await h.upload(a.token, bytes);
			expect(upload.status).toBe(201);
			expect(upload.body).toMatchObject({mime: 'image/webp', width: 40, height: 30});
		}
	});

	test('images over the pixel limit are refused before decoding', async () => {
		const {a} = users(h, ['a']);
		const exact = new Uint8Array(await solid(1000, 1000).png().toBuffer());
		expect((await h.upload(a.token, exact)).status).toBe(201);
		const over = new Uint8Array(await solid(1001, 1000).png().toBuffer());
		const upload = await h.upload(a.token, over);
		expect(upload.status).toBe(413);
		expect(upload.body).toMatchObject({code: 'IMAGE_TOO_MANY_PIXELS', max_pixels: 1_000_000});
	});

	test('/v1/config only advertises the accepted types', async () => {
		const config = await h.json(null, 'GET', '/v1/config');
		expect(config.body.accepted_image_types).toEqual(['image/jpeg', 'image/png', 'image/webp']);
	});
});
