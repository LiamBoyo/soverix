// SPDX-License-Identifier: AGPL-3.0-or-later

import {describe, expect, test} from 'vitest';
import type {Viewer} from '../src/auth/AuthService.ts';
import {ConfigError, loadConfig} from '../src/Config.ts';
import {HttpFluxerApi} from '../src/fluxer/FluxerClient.ts';
import {MediaSigner} from '../src/media/MediaSigner.ts';
import {textLength} from '../src/posts/PostService.ts';
import {RateLimiter} from '../src/RateLimiter.ts';
import {FLUXER_EPOCH, isSnowflake, SnowflakeGenerator} from '../src/Snowflake.ts';
import {canComment, canView, type VisibilityFacts} from '../src/visibility/CanView.ts';
import {BASE_ENV} from './support/Harness.ts';

const viewer = (overrides: Partial<Viewer> = {}): Viewer => ({
	userId: '10',
	friendIds: new Set(['20']),
	blockedEitherWay: new Set(),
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
		for (const visibility of ['selected', 'public', 'community', 'community_friends'] as const) {
			expect(canView(viewer(), post({visibility}))).toBe(false);
		}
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
				: respond(200, {id: '10', bot: false});
		});
		const call = {authorization: 'session-token', clientIp: '203.0.113.7, 172.18.0.1'};
		expect(await api.getCurrentUser(call)).toEqual({id: '10', bot: false, system: false});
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
