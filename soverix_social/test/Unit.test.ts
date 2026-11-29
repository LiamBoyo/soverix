// SPDX-License-Identifier: AGPL-3.0-or-later

import {describe, expect, test} from 'vitest';
import type {Viewer} from '../src/auth/AuthService.ts';
import {ConfigError, loadConfig} from '../src/Config.ts';
import {HttpFluxerApi} from '../src/fluxer/FluxerClient.ts';
import {sniffImageFormat} from '../src/media/ImageProcessor.ts';
import {MediaSigner} from '../src/media/MediaSigner.ts';
import {WorkQueue} from '../src/media/WorkQueue.ts';
import {textLength} from '../src/posts/PostService.ts';
import {clientIpKey, RateLimiter, UNKNOWN_CLIENT_IP_KEY} from '../src/RateLimiter.ts';
import {FLUXER_EPOCH, isSnowflake, SnowflakeGenerator} from '../src/Snowflake.ts';
import {canComment, canView, type VisibilityFacts} from '../src/visibility/CanView.ts';
import {BASE_ENV} from './support/Harness.ts';

const viewer = (overrides: Partial<Viewer> = {}): Viewer => ({
	userId: '10',
	friendIds: new Set(['20']),
	blockedEitherWay: new Set(),
	isAdmin: false,
	isOwner: false,
	...overrides,
});
const post = (overrides: Partial<VisibilityFacts> = {}): VisibilityFacts => ({
	authorUserId: '20',
	visibility: 'friends',
	deletedAt: null,
	...overrides,
});

describe('canView', () => {
	test('the author always sees their own live post', () => {
		expect(canView(viewer(), post({authorUserId: '10'}))).toBe(true);
	});
	test('friends see friends-only posts, strangers do not', () => {
		expect(canView(viewer(), post())).toBe(true);
		expect(canView(viewer(), post({authorUserId: '30'}))).toBe(false);
	});
	test('a block in either direction hides the post even if the friend list is stale', () => {
		expect(canView(viewer({blockedEitherWay: new Set(['20'])}), post())).toBe(false);
	});
	test('deleted posts are visible to nobody, the author included', () => {
		expect(canView(viewer(), post({deletedAt: new Date()}))).toBe(false);
		expect(canView(viewer(), post({authorUserId: '10', deletedAt: new Date()}))).toBe(false);
	});
	test('visibilities from later phases are denied for now', () => {
		for (const visibility of ['selected', 'community', 'community_friends'] as const) {
			expect(canView(viewer(), post({visibility}))).toBe(false);
		}
	});
	test('public posts: everyone who is not blocked either way', () => {
		const stranger = viewer({friendIds: new Set()});
		expect(canView(stranger, post({visibility: 'public'}))).toBe(true);
		expect(canView(viewer({blockedEitherWay: new Set(['20'])}), post({visibility: 'public'}))).toBe(false);
		expect(canComment(stranger, {...post({visibility: 'public'}), commentPolicy: 'everyone'})).toBe(true);
		expect(canComment(stranger, {...post({visibility: 'public'}), commentPolicy: 'friends'})).toBe(false);
	});
	test('comment policies', () => {
		expect(canComment(viewer(), {...post(), commentPolicy: 'everyone'})).toBe(true);
		expect(canComment(viewer(), {...post(), commentPolicy: 'friends'})).toBe(true);
		expect(canComment(viewer(), {...post(), commentPolicy: 'nobody'})).toBe(false);
		// The author can always comment on their own post; the policy only restricts others.
		for (const commentPolicy of ['everyone', 'friends', 'nobody'] as const) {
			expect(canComment(viewer(), {...post({authorUserId: '10'}), commentPolicy})).toBe(true);
		}
	});
});

describe('config', () => {
	test('defaults match the owner decisions: 2000 for posts, 1000 for comments', () => {
		const config = loadConfig(BASE_ENV);
		expect(config.limits.postMaxLength).toBe(2000);
		expect(config.limits.commentMaxLength).toBe(1000);
		expect(config.media.deletedRetentionDays).toBe(30);
		expect(config.allowedOrigins).toEqual(['https://web.soverix.chat', 'fluxer-app://app']);
	});
	test('lengths are configurable within their ceilings', () => {
		const config = loadConfig({...BASE_ENV, SOCIAL_POST_MAX_LENGTH: '5000', SOCIAL_COMMENT_MAX_LENGTH: '300'});
		expect(config.limits.postMaxLength).toBe(5000);
		expect(config.limits.commentMaxLength).toBe(300);
		expect(() => loadConfig({...BASE_ENV, SOCIAL_POST_MAX_LENGTH: '10001'})).toThrow(ConfigError);
		expect(() => loadConfig({...BASE_ENV, SOCIAL_POST_MAX_LENGTH: '0'})).toThrow(ConfigError);
	});
	test('the beta allow-list is optional and only accepts user ids', () => {
		expect(loadConfig(BASE_ENV).betaUserIds).toBeNull();
		expect(loadConfig({...BASE_ENV, SOCIAL_BETA_USER_IDS: ' , '}).betaUserIds).toBeNull();
		expect([...(loadConfig({...BASE_ENV, SOCIAL_BETA_USER_IDS: '1, 2\n3 3'}).betaUserIds ?? [])]).toEqual([
			'1',
			'2',
			'3',
		]);
		expect(() => loadConfig({...BASE_ENV, SOCIAL_BETA_USER_IDS: '123,alice'})).toThrow(ConfigError);
	});
	test('the client IP header defaults to x-forwarded-for and is lower-cased', () => {
		expect(loadConfig(BASE_ENV).clientIpHeader).toBe('x-forwarded-for');
		expect(loadConfig({...BASE_ENV, SOCIAL_CLIENT_IP_HEADER: ' CF-Connecting-IP '}).clientIpHeader).toBe(
			'cf-connecting-ip',
		);
		expect(() => loadConfig({...BASE_ENV, SOCIAL_CLIENT_IP_HEADER: 'x forwarded'})).toThrow(ConfigError);
	});
	test('hardening defaults: 40 MP input, negative token cache, per-IP limits', () => {
		const required = {
			SOCIAL_DATABASE_URL: BASE_ENV.SOCIAL_DATABASE_URL,
			SOCIAL_MEDIA_SIGNING_SECRET: BASE_ENV.SOCIAL_MEDIA_SIGNING_SECRET,
			SOCIAL_S3_ENDPOINT: BASE_ENV.SOCIAL_S3_ENDPOINT,
			SOCIAL_S3_ACCESS_KEY_ID: 'k',
			SOCIAL_S3_SECRET_ACCESS_KEY: 's',
		};
		const config = loadConfig(required);
		expect(config.limits.maxImageInputPixels).toBe(40_000_000);
		expect(config.limits.imageQueueMaxWaiting).toBe(8);
		expect(config.cache.negativeAuthTtlMs).toBe(300_000);
		expect(config.rateLimits.ip_request).toEqual({limit: 600, windowMs: 60_000});
		expect(config.rateLimits.auth_lookup).toEqual({limit: 30, windowMs: 60_000});
		expect(() => loadConfig({...required, SOCIAL_MAX_IMAGE_INPUT_PIXELS: '100000001'})).toThrow(ConfigError);
	});
	test('a short signing secret is rejected', () => {
		expect(() => loadConfig({...BASE_ENV, SOCIAL_MEDIA_SIGNING_SECRET: 'short'})).toThrow(ConfigError);
	});
});

describe('textLength', () => {
	test('counts code points, not UTF-16 units', () => {
		expect(textLength('árvíztűrő')).toBe(9);
		expect(textLength('👍👍')).toBe(2);
	});
});

describe('snowflakes', () => {
	test('are increasing, unique and carry the Fluxer epoch timestamp', () => {
		let now = Number(FLUXER_EPOCH) + 1_000_000;
		const ids = new SnowflakeGenerator(3, () => now);
		const generated = Array.from({length: 5000}, () => ids.next());
		expect(new Set(generated).size).toBe(5000);
		for (let i = 1; i < generated.length; i++) {
			expect(BigInt(generated[i]) > BigInt(generated[i - 1])).toBe(true);
		}
		expect(BigInt(generated[0]) >> 22n).toBe(1_000_000n);
		now -= 5000;
		expect(BigInt(ids.next()) > BigInt(generated[generated.length - 1])).toBe(true);
	});
	test('validation', () => {
		expect(isSnowflake('123')).toBe(true);
		expect(isSnowflake('0123')).toBe(false);
		expect(isSnowflake('9223372036854775808')).toBe(false);
		expect(isSnowflake('1 OR 1=1')).toBe(false);
	});
});

describe('media signer', () => {
	test('signatures verify, tampering and expiry fail', () => {
		let now = 1_800_000_000_000;
		const signer = new MediaSigner('x'.repeat(32), 3600, () => now);
		const {exp, sig} = signer.sign('42');
		expect(signer.verify('42', String(exp), sig).ok).toBe(true);
		expect(signer.verify('43', String(exp), sig).ok).toBe(false);
		expect(signer.verify('42', String(exp + 1), sig).ok).toBe(false);
		expect(signer.verify('42', String(exp), `${sig.slice(0, -1)}A`).ok).toBe(false);
		expect(signer.verify('42', undefined, sig).ok).toBe(false);
		now = exp * 1000;
		expect(signer.verify('42', String(exp), sig).ok).toBe(false);
	});
	test('the URL stays the same within a window so browsers can cache it', () => {
		let now = 1_800_000_000_000;
		const signer = new MediaSigner('x'.repeat(32), 3600, () => now);
		const first = signer.path('42');
		now += 60_000;
		expect(signer.path('42')).toBe(first);
		const {exp} = signer.sign('42');
		expect(exp * 1000 - now).toBeGreaterThanOrEqual(3600 * 1000 - 60_000);
	});
});

describe('rate limiter', () => {
	test('limits per user and action and reports a retry delay', () => {
		let now = 0;
		const limiter = new RateLimiter(
			{
				post: {limit: 2, windowMs: 10_000},
				comment: {limit: 1, windowMs: 10_000},
				like: {limit: 1, windowMs: 10_000},
				upload: {limit: 1, windowMs: 10_000},
				edit: {limit: 1, windowMs: 10_000},
				vote: {limit: 1, windowMs: 10_000},
				report: {limit: 1, windowMs: 10_000},
				moderation: {limit: 1, windowMs: 10_000},
				ip_request: {limit: 1, windowMs: 10_000},
				auth_lookup: {limit: 1, windowMs: 10_000},
			},
			() => now,
		);
		limiter.consume('post', 'a');
		limiter.consume('post', 'a');
		limiter.consume('post', 'b');
		limiter.consume('comment', 'a');
		expect(() => limiter.consume('post', 'a')).toThrow(
			expect.objectContaining({status: 429, extra: {retry_after: 10}}),
		);
		now = 10_000;
		expect(() => limiter.consume('post', 'a')).not.toThrow();
	});
});

describe('client IP key', () => {
	test('IPv4: the address itself, also as the first X-Forwarded-For entry', () => {
		expect(clientIpKey('203.0.113.7')).toBe('ip4:203.0.113.7');
		expect(clientIpKey(' 203.0.113.7 , 172.18.0.1')).toBe('ip4:203.0.113.7');
		expect(clientIpKey('::ffff:203.0.113.7')).toBe('ip4:203.0.113.7');
	});
	test('IPv6: one bucket per /64', () => {
		const key = clientIpKey('2001:db8:1:2::1');
		expect(key).toBe('ip6:2001:db8:1:2');
		expect(clientIpKey('2001:0DB8:0001:0002:ffff:ffff:ffff:ffff')).toBe(key);
		expect(clientIpKey('[2001:db8:1:2::abcd]')).toBe(key);
		expect(clientIpKey('fe80::1%eth0')).toBe('ip6:fe80:0:0:0');
		expect(clientIpKey('2001:db8:1:3::1')).not.toBe(key);
		expect(clientIpKey('::1')).toBe('ip6:0:0:0:0');
		expect(clientIpKey('64:ff9b::192.0.2.1')).toBe('ip6:64:ff9b:0:0');
	});
	test('missing or non-IP values share one bucket', () => {
		for (const value of [undefined, '', 'unknown', 'evil.example', '999.1.1.1', 'a, b']) {
			expect(clientIpKey(value)).toBe(UNKNOWN_CLIENT_IP_KEY);
		}
	});
});

describe('image format sniffing', () => {
	test('only JPEG, PNG and WebP signatures are recognised', () => {
		const bytes = (...values: Array<number>) => new Uint8Array(values);
		const ascii = (text: string) => [...text].map((ch) => ch.charCodeAt(0));
		expect(sniffImageFormat(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('jpeg');
		expect(sniffImageFormat(bytes(0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a))).toBe('png');
		expect(sniffImageFormat(bytes(...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP')))).toBe('webp');
		// ISO BMFF (HEIF/AVIF): ....ftypheic / ....ftypavif
		expect(sniffImageFormat(bytes(0, 0, 0, 0x18, ...ascii('ftypheic')))).toBeNull();
		expect(sniffImageFormat(bytes(0, 0, 0, 0x1c, ...ascii('ftypavif')))).toBeNull();
		expect(sniffImageFormat(bytes(...ascii('GIF89a')))).toBeNull();
		expect(sniffImageFormat(bytes(...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WAVE')))).toBeNull();
		expect(sniffImageFormat(bytes(0xff, 0xd8))).toBeNull();
	});
});

describe('work queue', () => {
	test('runs one job at a time, keeps order and refuses beyond the waiting limit', async () => {
		const queue = new WorkQueue(1, 2);
		const order: Array<string> = [];
		const gates = new Map<string, () => void>();
		const job = (name: string) => () =>
			new Promise<string>((resolve) => {
				order.push(`start ${name}`);
				gates.set(name, () => {
					order.push(`end ${name}`);
					resolve(name);
				});
			});
		const a = queue.run(job('a'));
		const b = queue.run(job('b'));
		const c = queue.run(job('c'));
		await expect(queue.run(job('d'))).rejects.toMatchObject({status: 503, code: 'MEDIA_BUSY'});
		expect(queue.activeCount).toBe(1);
		expect(queue.waitingCount).toBe(2);
		gates.get('a')?.();
		await a;
		await new Promise((resolve) => setImmediate(resolve));
		gates.get('b')?.();
		await b;
		await new Promise((resolve) => setImmediate(resolve));
		gates.get('c')?.();
		expect(await c).toBe('c');
		expect(order).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
		expect(queue.activeCount).toBe(0);
	});
	test('a failing job frees its slot', async () => {
		const queue = new WorkQueue(1, 0);
		await expect(queue.run(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
		expect(await queue.run(() => Promise.resolve(1))).toBe(1);
	});
});

describe('HttpFluxerApi', () => {
	const respond = (status: number, body: unknown) =>
		new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
	const caller = {authorization: 't', clientIp: '203.0.113.7'};
	const apiWith = (fetchImpl: typeof fetch, header = 'x-forwarded-for') =>
		new HttpFluxerApi('http://api', 1000, header, fetchImpl);

	test('forwards the Authorization and the client IP header unchanged to /v1 endpoints', async () => {
		const seen: Array<{url: string; auth: string | null; ip: string | null}> = [];
		const api = new HttpFluxerApi('http://api:8080', 1000, 'x-forwarded-for', async (input, init) => {
			const headers = new Headers(init?.headers);
			seen.push({url: String(input), auth: headers.get('Authorization'), ip: headers.get('X-Forwarded-For')});
			return String(input).endsWith('/relationships')
				? respond(200, [
						{id: '11', type: 1},
						{id: '12', type: 2},
						{id: '13', type: 3},
						{id: 'bogus', type: 1},
					])
				: respond(200, {id: '10', bot: false, is_staff: true});
		});
		const call = {authorization: 'session-token', clientIp: '203.0.113.7, 172.18.0.1'};
		expect(await api.getCurrentUser(call)).toEqual({id: '10', bot: false, system: false, staff: true});
		expect(await api.getRelationships(call)).toEqual({friendIds: ['11'], blockedIds: ['12']});
		expect(seen).toEqual([
			{url: 'http://api:8080/v1/users/@me', auth: 'session-token', ip: '203.0.113.7, 172.18.0.1'},
			{url: 'http://api:8080/v1/users/@me/relationships', auth: 'session-token', ip: '203.0.113.7, 172.18.0.1'},
		]);
	});
	test('the client IP goes out under the configured header name', async () => {
		let headers = new Headers();
		await apiWith(async (_input, init) => {
			headers = new Headers(init?.headers);
			return respond(200, {id: '10'});
		}, 'cf-connecting-ip').getCurrentUser(caller);
		expect(headers.get('cf-connecting-ip')).toBe('203.0.113.7');
		expect(headers.get('x-forwarded-for')).toBeNull();
	});
	test('401 means an invalid token, other failures are upstream errors', async () => {
		expect(await apiWith(async () => respond(401, {})).getCurrentUser(caller)).toBeNull();
		await expect(apiWith(async () => respond(500, {})).getCurrentUser(caller)).rejects.toMatchObject({status: 502});
		await expect(
			apiWith(async () => {
				throw new TypeError('fetch failed');
			}).getCurrentUser(caller),
		).rejects.toMatchObject({status: 502});
		await expect(apiWith(async () => respond(200, {nope: true})).getCurrentUser(caller)).rejects.toMatchObject({
			status: 502,
		});
	});
	test('403 is not an invalid token: it surfaces as FLUXER_FORBIDDEN with the API code', async () => {
		await expect(
			apiWith(async () => respond(403, {code: 'FORBIDDEN', message: 'Forbidden'})).getRelationships(caller),
		).rejects.toMatchObject({status: 403, code: 'FLUXER_FORBIDDEN', extra: {fluxer_code: 'FORBIDDEN'}});
		await expect(apiWith(async () => new Response('nope', {status: 403})).getCurrentUser(caller)).rejects.toMatchObject(
			{code: 'FLUXER_FORBIDDEN', extra: {fluxer_code: null}},
		);
	});
});
