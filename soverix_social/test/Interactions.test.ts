// SPDX-License-Identifier: AGPL-3.0-or-later

import {afterAll, beforeAll, beforeEach, describe, expect, test} from 'vitest';
import {createHarness, type Harness, users} from './support/Harness.ts';

let h: Harness;
beforeAll(async () => {
	h = await createHarness({
		SOCIAL_COMMENT_MAX_LENGTH: '10',
		SOCIAL_RATE_COMMENTS_PER_10_MINUTES: '1000',
		SOCIAL_RATE_LIKES_PER_MINUTE: '1000',
	});
});
afterAll(async () => {
	await h.db.close();
});
beforeEach(async () => {
	await h.reset();
});

/** Author `b` with friends `a` and `c`; `a` and `c` are not friends with each other. */
async function triangle(policy: 'everyone' | 'friends' | 'nobody' = 'everyone') {
	const people = users(h, ['a', 'b', 'c']);
	h.fluxer.befriend(people.a.id, people.b.id);
	h.fluxer.befriend(people.c.id, people.b.id);
	const post = (await h.json(people.b.token, 'POST', '/v1/posts', {body: 'post', comment_policy: policy})).body;
	return {...people, postId: post.id as string};
}

async function comment(token: string, postId: string, body: string, parentId?: string) {
	const response = await h.json(token, 'POST', `/v1/posts/${postId}/comments`, {body, parent_id: parentId ?? null});
	expect(response.status).toBe(201);
	return response.body;
}

/** Makes `blocker` block `blocked` in Fluxer and lets Social see it via a request by the blocker. */
async function blockAndSync(blocker: {id: string; token: string}, blocked: {id: string}) {
	h.fluxer.block(blocker.id, blocked.id);
	expect((await h.json(blocker.token, 'GET', '/v1/feed')).status).toBe(200);
}

describe('likes', () => {
	test('like and unlike are idempotent and keep the count right', async () => {
		const {a, c, postId} = await triangle();
		expect((await h.json(a.token, 'PUT', `/v1/posts/${postId}/like`)).body).toEqual({liked: true, like_count: 1});
		expect((await h.json(a.token, 'PUT', `/v1/posts/${postId}/like`)).body).toEqual({liked: true, like_count: 1});
		expect((await h.json(c.token, 'PUT', `/v1/posts/${postId}/like`)).body).toEqual({liked: true, like_count: 2});
		expect((await h.json(a.token, 'DELETE', `/v1/posts/${postId}/like`)).body).toEqual({liked: false, like_count: 1});
		expect((await h.json(a.token, 'DELETE', `/v1/posts/${postId}/like`)).body).toEqual({liked: false, like_count: 1});
		expect((await h.json(c.token, 'GET', `/v1/posts/${postId}`)).body).toMatchObject({
			like_count: 1,
			liked_by_me: true,
		});
	});

	test('strangers cannot like or list likes', async () => {
		const {postId} = await triangle();
		const {d} = users(h, ['d']);
		expect((await h.json(d.token, 'PUT', `/v1/posts/${postId}/like`)).body.code).toBe('POST_UNAVAILABLE');
		expect((await h.json(d.token, 'GET', `/v1/posts/${postId}/likes`)).status).toBe(404);
	});

	test('likers list pages and hides users blocked in either direction', async () => {
		const {a, b, c, postId} = await triangle();
		await h.json(a.token, 'PUT', `/v1/posts/${postId}/like`);
		h.clock.now += 1000;
		await h.json(c.token, 'PUT', `/v1/posts/${postId}/like`);
		const all = await h.json(b.token, 'GET', `/v1/posts/${postId}/likes?limit=1`);
		expect(all.body.users).toHaveLength(1);
		expect(all.body.next_offset).toBe(1);
		const rest = await h.json(b.token, 'GET', `/v1/posts/${postId}/likes?limit=1&offset=1`);
		expect(rest.body.next_offset).toBeNull();
		expect(new Set([...all.body.users, ...rest.body.users].map((u: {user_id: string}) => u.user_id))).toEqual(
			new Set([a.id, c.id]),
		);

		// c blocks a. Fluxer only tells c about it, yet a must stop seeing c's like too.
		await blockAndSync(c, a);
		const seenByA = await h.json(a.token, 'GET', `/v1/posts/${postId}/likes`);
		expect(seenByA.body.users.map((u: {user_id: string}) => u.user_id)).toEqual([a.id]);
		expect((await h.json(a.token, 'GET', `/v1/posts/${postId}`)).body.like_count).toBe(1);
		const seenByC = await h.json(c.token, 'GET', `/v1/posts/${postId}/likes`);
		expect(seenByC.body.users.map((u: {user_id: string}) => u.user_id)).toEqual([c.id]);
		// The author is not involved in the block and sees both.
		expect((await h.json(b.token, 'GET', `/v1/posts/${postId}`)).body.like_count).toBe(2);
	});
});

describe('comments', () => {
	test('two-level threads: replies embed under top-level comments', async () => {
		const {a, b, c, postId} = await triangle();
		const top = await comment(a.token, postId, 'first');
		const reply = await comment(b.token, postId, 'reply', top.id);
		expect(reply).toMatchObject({parent_id: top.id, state: 'visible', author_id: b.id, can_delete: true});
		await comment(c.token, postId, 'second');
		const list = await h.json(c.token, 'GET', `/v1/posts/${postId}/comments`);
		expect(list.body.next_after).toBeNull();
		expect(list.body.comments).toMatchObject([
			{id: top.id, body: 'first', reply_count: 1, replies: [{id: reply.id, body: 'reply'}], can_delete: false},
			{body: 'second', reply_count: 0, replies: [], can_delete: true},
		]);
		expect((await h.json(a.token, 'GET', `/v1/posts/${postId}`)).body.comment_count).toBe(3);
	});

	test('replying to a reply is rejected', async () => {
		const {a, b, postId} = await triangle();
		const top = await comment(a.token, postId, 'top');
		const reply = await comment(b.token, postId, 'reply', top.id);
		const response = await h.json(a.token, 'POST', `/v1/posts/${postId}/comments`, {body: 'deep', parent_id: reply.id});
		expect(response.status).toBe(400);
		expect(response.body.reason).toBe('REPLY_DEPTH_EXCEEDED');
	});

	test('a parent from another post is rejected', async () => {
		const {a, b, postId} = await triangle();
		const other = (await h.json(b.token, 'POST', '/v1/posts', {body: 'other'})).body;
		const top = await comment(a.token, other.id, 'top');
		const response = await h.json(a.token, 'POST', `/v1/posts/${postId}/comments`, {body: 'x', parent_id: top.id});
		expect(response.body.reason).toBe('PARENT_UNAVAILABLE');
	});

	test('the comment length limit comes from configuration', async () => {
		const {a, postId} = await triangle();
		await comment(a.token, postId, 'é'.repeat(10));
		const response = await h.json(a.token, 'POST', `/v1/posts/${postId}/comments`, {body: 'é'.repeat(11)});
		expect(response.body).toMatchObject({code: 'VALIDATION_FAILED', max_length: 10});
		expect((await h.json(a.token, 'POST', `/v1/posts/${postId}/comments`, {body: '  '})).status).toBe(400);
	});

	test('comment policy "nobody" blocks everyone except the author', async () => {
		const {a, b, c, postId} = await triangle('nobody');
		for (const token of [a.token, c.token]) {
			expect((await h.json(token, 'POST', `/v1/posts/${postId}/comments`, {body: 'x'})).body.code).toBe(
				'COMMENTS_DISABLED',
			);
		}
		expect((await h.json(a.token, 'GET', `/v1/posts/${postId}`)).body.can_comment).toBe(false);
		const own = await comment(b.token, postId, 'note');
		await comment(b.token, postId, 'reply', own.id);
		expect((await h.json(b.token, 'GET', `/v1/posts/${postId}`)).body).toMatchObject({
			can_comment: true,
			comment_count: 2,
		});
		// Others still read the author's comments, they just cannot write.
		expect((await h.json(a.token, 'GET', `/v1/posts/${postId}/comments`)).body.comments).toHaveLength(1);
	});

	test('strangers can neither read nor write comments', async () => {
		const {postId} = await triangle();
		const {d} = users(h, ['d']);
		expect((await h.json(d.token, 'GET', `/v1/posts/${postId}/comments`)).status).toBe(404);
		expect((await h.json(d.token, 'POST', `/v1/posts/${postId}/comments`, {body: 'x'})).status).toBe(404);
	});

	test('a deleted comment with replies stays as a placeholder, without replies it disappears', async () => {
		const {a, b, c, postId} = await triangle();
		const withReplies = await comment(a.token, postId, 'parent');
		await comment(c.token, postId, 'child', withReplies.id);
		const lonely = await comment(a.token, postId, 'lonely');
		expect((await h.call(a.token, 'DELETE', `/v1/comments/${withReplies.id}`)).status).toBe(204);
		expect((await h.call(a.token, 'DELETE', `/v1/comments/${lonely.id}`)).status).toBe(204);
		expect((await h.call(a.token, 'DELETE', `/v1/comments/${lonely.id}`)).status).toBe(204);
		const list = await h.json(b.token, 'GET', `/v1/posts/${postId}/comments`);
		expect(list.body.comments).toEqual([
			expect.objectContaining({
				id: withReplies.id,
				state: 'deleted',
				author_id: null,
				body: null,
				can_delete: false,
				reply_count: 1,
				replies: [expect.objectContaining({body: 'child'})],
			}),
		]);
		expect((await h.json(b.token, 'GET', `/v1/posts/${postId}`)).body.comment_count).toBe(1);
		// Replying to a deleted comment is not possible.
		const reply = await h.json(c.token, 'POST', `/v1/posts/${postId}/comments`, {body: 'x', parent_id: withReplies.id});
		expect(reply.body.reason).toBe('PARENT_UNAVAILABLE');
	});

	test('the post author may delete any comment under their post, others may not', async () => {
		const {a, b, c, postId} = await triangle();
		const byA = await comment(a.token, postId, 'a says');
		expect((await h.json(c.token, 'DELETE', `/v1/comments/${byA.id}`)).body.code).toBe('NOT_ALLOWED');
		const {d} = users(h, ['d']);
		expect((await h.json(d.token, 'DELETE', `/v1/comments/${byA.id}`)).body.code).toBe('COMMENT_NOT_FOUND');
		expect((await h.call(b.token, 'DELETE', `/v1/comments/${byA.id}`)).status).toBe(204);
		const [row] = await h.db.query<{deleted_by: string}>(
			'SELECT deleted_by::text AS deleted_by FROM comments WHERE id = $1',
			[byA.id],
		);
		expect(row.deleted_by).toBe(b.id);
	});

	test('a commenter can still delete their comment after losing access to the post', async () => {
		const {a, b, postId} = await triangle();
		const byA = await comment(a.token, postId, 'mine');
		h.fluxer.unfriend(a.id, b.id);
		expect((await h.call(a.token, 'DELETE', `/v1/comments/${byA.id}`)).status).toBe(204);
	});

	test('blocks hide comments and replies in both directions; blocked parents become placeholders', async () => {
		const {a, b, c, postId} = await triangle();
		const byC = await comment(c.token, postId, 'c top');
		await comment(b.token, postId, 'b to c', byC.id);
		const byA = await comment(a.token, postId, 'a top');
		await comment(c.token, postId, 'c to a', byA.id);

		// c blocks a; only c's relationship list says so.
		await blockAndSync(c, a);

		const seenByA = (await h.json(a.token, 'GET', `/v1/posts/${postId}/comments`)).body.comments;
		expect(seenByA).toEqual([
			expect.objectContaining({
				id: byC.id,
				state: 'unavailable',
				author_id: null,
				body: null,
				reply_count: 1,
				replies: [expect.objectContaining({body: 'b to c'})],
			}),
			expect.objectContaining({id: byA.id, state: 'visible', reply_count: 0, replies: []}),
		]);
		expect((await h.json(a.token, 'GET', `/v1/posts/${postId}`)).body.comment_count).toBe(2);

		const seenByC = (await h.json(c.token, 'GET', `/v1/posts/${postId}/comments`)).body.comments;
		// c still sees its own reply, so a's comment stays as a placeholder above it.
		expect(seenByC).toEqual([
			expect.objectContaining({id: byC.id, state: 'visible'}),
			expect.objectContaining({
				id: byA.id,
				state: 'unavailable',
				author_id: null,
				body: null,
				replies: [expect.objectContaining({body: 'c to a'})],
			}),
		]);

		// Neither can reply to the other's comment.
		const aToC = await h.json(a.token, 'POST', `/v1/posts/${postId}/comments`, {body: 'x', parent_id: byC.id});
		expect(aToC.body.reason).toBe('PARENT_UNAVAILABLE');
		const cToA = await h.json(c.token, 'POST', `/v1/posts/${postId}/comments`, {body: 'x', parent_id: byA.id});
		expect(cToA.body.reason).toBe('PARENT_UNAVAILABLE');

		// The author sees everything.
		const seenByB = (await h.json(b.token, 'GET', `/v1/posts/${postId}/comments`)).body.comments;
		expect(seenByB.map((x: {state: string; reply_count: number}) => [x.state, x.reply_count])).toEqual([
			['visible', 1],
			['visible', 1],
		]);
	});

	test('top-level comments and replies page independently', async () => {
		const {a, b, postId} = await triangle();
		const tops = [];
		for (let i = 0; i < 3; i++) {
			tops.push(await comment(a.token, postId, `t${i}`));
		}
		const replies = [];
		for (let i = 0; i < 5; i++) {
			replies.push(await comment(b.token, postId, `r${i}`, tops[0].id));
		}
		const page1 = await h.json(a.token, 'GET', `/v1/posts/${postId}/comments?limit=2`);
		expect(page1.body.comments.map((x: {id: string}) => x.id)).toEqual([tops[0].id, tops[1].id]);
		expect(page1.body.comments[0].reply_count).toBe(5);
		expect(page1.body.comments[0].replies.map((x: {id: string}) => x.id)).toEqual(replies.slice(0, 3).map((x) => x.id));
		const page2 = await h.json(a.token, 'GET', `/v1/posts/${postId}/comments?limit=2&after=${page1.body.next_after}`);
		expect(page2.body).toMatchObject({comments: [{id: tops[2].id}], next_after: null});

		const more = await h.json(
			a.token,
			'GET',
			`/v1/posts/${postId}/comments?parent_id=${tops[0].id}&after=${replies[2].id}&limit=10`,
		);
		expect(more.body.comments.map((x: {id: string}) => x.id)).toEqual(replies.slice(3).map((x) => x.id));
		expect((await h.json(a.token, 'GET', `/v1/posts/${postId}/comments?parent_id=${replies[0].id}`)).status).toBe(404);
	});

	test('comments on a deleted post are gone with it', async () => {
		const {a, b, postId} = await triangle();
		await comment(a.token, postId, 'x');
		await h.call(b.token, 'DELETE', `/v1/posts/${postId}`);
		expect((await h.json(a.token, 'GET', `/v1/posts/${postId}/comments`)).status).toBe(404);
		expect((await h.json(a.token, 'POST', `/v1/posts/${postId}/comments`, {body: 'y'})).status).toBe(404);
	});
});
