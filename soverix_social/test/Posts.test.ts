// SPDX-License-Identifier: AGPL-3.0-or-later

import {afterAll, beforeAll, beforeEach, describe, expect, test} from 'vitest';
import {runMigrations} from '../src/db/Migrations.ts';
import {createHarness, type Harness, users} from './support/Harness.ts';

let h: Harness;
beforeAll(async () => {
	h = await createHarness({SOCIAL_POST_MAX_LENGTH: '20', SOCIAL_RATE_POSTS_PER_HOUR: '1000'});
});
afterAll(async () => {
	await h.db.close();
});
beforeEach(async () => {
	await h.reset();
});

async function post(token: string, body: string, extra: Record<string, unknown> = {}) {
	const response = await h.json(token, 'POST', '/v1/posts', {body, ...extra});
	expect(response.status).toBe(201);
	return response.body;
}

describe('auth', () => {
	test('missing, unknown and bot tokens are rejected', async () => {
		const bot = h.fluxer.addUser('900000000000000001', {bot: true});
		const system = h.fluxer.addUser('900000000000000002', {system: true});
		expect((await h.json(null, 'GET', '/v1/feed')).body.code).toBe('UNAUTHORIZED');
		expect((await h.json('nope', 'GET', '/v1/feed')).status).toBe(401);
		expect((await h.json(bot, 'GET', '/v1/feed')).body.code).toBe('BOTS_NOT_ALLOWED');
		expect((await h.json(system, 'GET', '/v1/feed')).status).toBe(403);
	});

	test('the token and relationship lookups are cached', async () => {
		const cached = await createHarness({
			SOCIAL_AUTH_CACHE_TTL_SECONDS: '60',
			SOCIAL_RELATIONSHIP_CACHE_TTL_SECONDS: '45',
		});
		try {
			const {a} = users(cached, ['a']);
			for (let i = 0; i < 3; i++) {
				expect((await cached.json(a.token, 'GET', '/v1/feed')).status).toBe(200);
			}
			expect(cached.fluxer.currentUserCalls).toBe(1);
			expect(cached.fluxer.relationshipCalls).toBe(1);
			cached.clock.now += 46_000;
			await cached.json(a.token, 'GET', '/v1/feed');
			expect(cached.fluxer.currentUserCalls).toBe(1);
			expect(cached.fluxer.relationshipCalls).toBe(2);
		} finally {
			await cached.db.close();
		}
	});

	test('every relationship refresh replaces the block snapshot', async () => {
		const {a, b, c} = users(h, ['a', 'b', 'c']);
		h.fluxer.block(a.id, b.id);
		h.fluxer.block(a.id, c.id);
		await h.json(a.token, 'GET', '/v1/feed');
		const snapshot = async () =>
			(await h.db.query<{blocked: string}>('SELECT blocked_user_id::text AS blocked FROM user_blocks ORDER BY 1')).map(
				(row) => row.blocked,
			);
		expect(await snapshot()).toEqual([b.id, c.id].sort());
		// Fluxer has no "unblock" in the fake; simulate it by rebuilding the user's state.
		h.fluxer.addUser(a.id);
		(h.fluxer as unknown as {blocks: Map<string, Set<string>>}).blocks.set(a.id, new Set([c.id]));
		await h.json(a.token, 'GET', '/v1/feed');
		expect(await snapshot()).toEqual([c.id]);
	});
});

describe('creating posts', () => {
	test('text post round trip with defaults', async () => {
		const {a} = users(h, ['a']);
		const created = await post(a.token, '  Szia **világ**  ');
		expect(created).toMatchObject({
			author_id: a.id,
			body: 'Szia **világ**',
			visibility: 'friends',
			comment_policy: 'everyone',
			media: [],
			like_count: 0,
			comment_count: 0,
			liked_by_me: false,
			can_comment: true,
			can_delete: true,
			edited_at: null,
		});
		expect((await h.json(a.token, 'GET', `/v1/posts/${created.id}`)).body).toEqual(created);
	});

	test('the length limit comes from configuration and counts characters', async () => {
		const {a} = users(h, ['a']);
		await post(a.token, 'ő'.repeat(20));
		const tooLong = await h.json(a.token, 'POST', '/v1/posts', {body: 'ő'.repeat(21)});
		expect(tooLong.status).toBe(400);
		expect(tooLong.body).toMatchObject({code: 'VALIDATION_FAILED', field: 'body', max_length: 20});
		expect((await h.json(a.token, 'GET', '/v1/config')).body.post_max_length).toBe(20);
	});

	test('empty posts, unknown fields and later-phase visibilities are rejected', async () => {
		const {a} = users(h, ['a']);
		expect((await h.json(a.token, 'POST', '/v1/posts', {body: '   '})).status).toBe(400);
		expect((await h.json(a.token, 'POST', '/v1/posts', {body: 'x', visibility: 'selected'})).status).toBe(400);
		// Everyone needs a right from an admin (Admin.test.ts).
		const publicPost = await h.json(a.token, 'POST', '/v1/posts', {body: 'x', visibility: 'public'});
		expect(publicPost.status).toBe(403);
		expect(publicPost.body.code).toBe('PUBLIC_POSTING_NOT_ALLOWED');
		expect((await h.json(a.token, 'POST', '/v1/posts', {body: 'x', quoted_post_id: '1'})).status).toBe(400);
		expect((await h.json(a.token, 'POST', '/v1/posts', {body: 'x', comment_policy: 'maybe'})).status).toBe(400);
		expect((await h.json(a.token, 'POST', '/v1/posts', 'not json')).body.code).toBe('VALIDATION_FAILED');
		expect((await h.json(a.token, 'POST', '/v1/posts', {body: 'x', comment_policy: 'nobody'})).body).toMatchObject({
			comment_policy: 'nobody',
			// The author may always comment on their own post.
			can_comment: true,
		});
	});

	test('the posting rate limit answers 429 with Retry-After', async () => {
		const limited = await createHarness({SOCIAL_RATE_POSTS_PER_HOUR: '2'});
		try {
			const {a} = users(limited, ['a']);
			for (let i = 0; i < 2; i++) {
				expect((await limited.json(a.token, 'POST', '/v1/posts', {body: `p${i}`})).status).toBe(201);
			}
			const response = await limited.call(a.token, 'POST', '/v1/posts', {body: 'p3'});
			expect(response.status).toBe(429);
			expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
			// Invalid requests do not use up the quota of a different user.
			const {b} = users(limited, ['b']);
			expect((await limited.json(b.token, 'POST', '/v1/posts', {body: 'ok'})).status).toBe(201);
		} finally {
			await limited.db.close();
		}
	});
});

describe('visibility', () => {
	test('the feed shows own and friends posts only, newest first', async () => {
		const {a, b, c} = users(h, ['a', 'b', 'c']);
		h.fluxer.befriend(a.id, b.id);
		const p1 = await post(a.token, 'a1');
		const p2 = await post(b.token, 'b1');
		await post(c.token, 'c1');
		const feed = await h.json(a.token, 'GET', '/v1/feed');
		expect(feed.body.posts.map((p: {id: string}) => p.id)).toEqual([p2.id, p1.id]);
		expect(feed.body.posts[0].can_delete).toBe(false);
		expect((await h.json(c.token, 'GET', `/v1/posts/${p1.id}`)).body.code).toBe('POST_UNAVAILABLE');
		expect((await h.json(c.token, 'GET', '/v1/posts/999999999999999999')).body.code).toBe('POST_UNAVAILABLE');
		expect((await h.json(c.token, 'GET', '/v1/posts/abc')).status).toBe(404);
	});

	test('unfriending hides posts immediately', async () => {
		const {a, b} = users(h, ['a', 'b']);
		h.fluxer.befriend(a.id, b.id);
		const p = await post(b.token, 'hello');
		expect((await h.json(a.token, 'GET', `/v1/posts/${p.id}`)).status).toBe(200);
		h.fluxer.unfriend(a.id, b.id);
		expect((await h.json(a.token, 'GET', `/v1/posts/${p.id}`)).status).toBe(404);
	});

	test('a block hides posts in both directions', async () => {
		const {a, b} = users(h, ['a', 'b']);
		h.fluxer.befriend(a.id, b.id);
		const pa = await post(a.token, 'from a');
		const pb = await post(b.token, 'from b');
		h.fluxer.block(b.id, a.id);
		await h.json(b.token, 'GET', '/v1/feed');
		expect((await h.json(a.token, 'GET', `/v1/posts/${pb.id}`)).status).toBe(404);
		expect((await h.json(b.token, 'GET', `/v1/posts/${pa.id}`)).status).toBe(404);
		expect((await h.json(a.token, 'GET', '/v1/feed')).body.posts.map((p: {id: string}) => p.id)).toEqual([pa.id]);
	});

	test('the feed pages with before / next_before', async () => {
		const {a} = users(h, ['a']);
		const ids: Array<string> = [];
		for (let i = 0; i < 5; i++) {
			ids.push((await post(a.token, `p${i}`)).id);
		}
		const first = await h.json(a.token, 'GET', '/v1/feed?limit=2');
		expect(first.body.posts.map((p: {id: string}) => p.id)).toEqual([ids[4], ids[3]]);
		const second = await h.json(a.token, 'GET', `/v1/feed?limit=2&before=${first.body.next_before}`);
		expect(second.body.posts.map((p: {id: string}) => p.id)).toEqual([ids[2], ids[1]]);
		const third = await h.json(a.token, 'GET', `/v1/feed?limit=2&before=${second.body.next_before}`);
		expect(third.body).toMatchObject({posts: [{id: ids[0]}], next_before: null});
	});

	test('only the latest sort exists in phase 1', async () => {
		const {a} = users(h, ['a']);
		expect((await h.json(a.token, 'GET', '/v1/feed?sort=latest')).status).toBe(200);
		expect((await h.json(a.token, 'GET', '/v1/feed?sort=trending')).status).toBe(400);
		expect((await h.json(a.token, 'GET', '/v1/feed?limit=500')).status).toBe(400);
	});

	test('user walls follow the same rule', async () => {
		const {a, b, c} = users(h, ['a', 'b', 'c']);
		h.fluxer.befriend(a.id, b.id);
		const pb = await post(b.token, 'b wall');
		await post(a.token, 'not on b wall');
		expect((await h.json(a.token, 'GET', `/v1/users/${b.id}/posts`)).body.posts.map((p: {id: string}) => p.id)).toEqual(
			[pb.id],
		);
		expect((await h.json(b.token, 'GET', `/v1/users/${b.id}/posts`)).body.posts).toHaveLength(1);
		expect((await h.json(c.token, 'GET', `/v1/users/${b.id}/posts`)).body).toEqual({posts: [], next_before: null});
	});
});

describe('deleting posts', () => {
	test('only the author can delete; afterwards nobody sees the post', async () => {
		const {a, b, c} = users(h, ['a', 'b', 'c']);
		h.fluxer.befriend(a.id, b.id);
		const p = await post(a.token, 'bye');
		expect((await h.json(b.token, 'DELETE', `/v1/posts/${p.id}`)).body.code).toBe('NOT_POST_AUTHOR');
		expect((await h.json(c.token, 'DELETE', `/v1/posts/${p.id}`)).body.code).toBe('POST_UNAVAILABLE');
		expect((await h.call(a.token, 'DELETE', `/v1/posts/${p.id}`)).status).toBe(204);
		expect((await h.json(a.token, 'GET', `/v1/posts/${p.id}`)).status).toBe(404);
		expect((await h.json(b.token, 'GET', '/v1/feed')).body.posts).toEqual([]);
		expect((await h.json(a.token, 'DELETE', `/v1/posts/${p.id}`)).status).toBe(404);
		const [row] = await h.db.query<{deleted_by: string}>(
			'SELECT deleted_by::text AS deleted_by FROM posts WHERE id = $1',
			[p.id],
		);
		expect(row.deleted_by).toBe(a.id);
	});
});

describe('migrations', () => {
	test('running them again is a no-op', async () => {
		expect(await runMigrations(h.db)).toEqual([]);
	});
});
