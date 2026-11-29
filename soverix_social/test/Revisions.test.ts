// SPDX-License-Identifier: AGPL-3.0-or-later

import sharp from 'sharp';
import {afterAll, beforeAll, beforeEach, describe, expect, test} from 'vitest';
import {MIGRATIONS, runMigrations} from '../src/db/Migrations.ts';
import {createHarness, type Harness, users} from './support/Harness.ts';
import {PgliteDatabase} from './support/PgliteDatabase.ts';

let h: Harness;
beforeAll(async () => {
	h = await createHarness({
		SOCIAL_POST_MAX_LENGTH: '50',
		SOCIAL_MAX_MEDIA_PER_POST: '3',
		SOCIAL_MAX_REVISIONS_PER_POST: '3',
		SOCIAL_RATE_POSTS_PER_HOUR: '1000',
		SOCIAL_RATE_EDITS_PER_HOUR: '1000',
		SOCIAL_RATE_UPLOADS_PER_HOUR: '1000',
		SOCIAL_RATE_COMMENTS_PER_10_MINUTES: '1000',
	});
});
afterAll(async () => {
	await h.db.close();
});
beforeEach(async () => {
	await h.reset();
	h.storage.objects.clear();
});

async function createPost(token: string, body: string, extra: Record<string, unknown> = {}) {
	const response = await h.json(token, 'POST', '/v1/posts', {body, ...extra});
	expect(response.status).toBe(201);
	return response.body;
}

async function edit(token: string, postId: string, patch: unknown) {
	return await h.json(token, 'PATCH', `/v1/posts/${postId}`, patch);
}

async function uploadImage(token: string, shade: number) {
	const bytes = await sharp({create: {width: 20, height: 10, channels: 3, background: {r: shade, g: 0, b: 0}}})
		.png()
		.toBuffer();
	const upload = await h.upload(token, new Uint8Array(bytes));
	expect(upload.status).toBe(201);
	return upload.body as {id: string; url: string};
}

const mediaIds = (list: ReadonlyArray<{id: string}>) => list.map((item) => item.id);

describe('editing', () => {
	test('the author edits the text: edited_at is set, likes and comments stay', async () => {
		const {a, b} = users(h, ['a', 'b']);
		h.fluxer.befriend(a.id, b.id);
		const post = await createPost(a.token, 'first version');
		expect(post).toMatchObject({edited_at: null, can_edit: true});
		expect((await h.json(b.token, 'PUT', `/v1/posts/${post.id}/like`)).status).toBe(200);
		expect((await h.json(b.token, 'POST', `/v1/posts/${post.id}/comments`, {body: 'nice'})).status).toBe(201);

		h.clock.now += 5_000;
		const edited = await edit(a.token, post.id, {body: '  second version  '});
		expect(edited.status).toBe(200);
		expect(edited.body).toMatchObject({id: post.id, body: 'second version', like_count: 1, comment_count: 1});
		expect(edited.body.edited_at).not.toBeNull();
		expect(edited.body.created_at).toBe(post.created_at);

		const seenByFriend = await h.json(b.token, 'GET', `/v1/posts/${post.id}`);
		expect(seenByFriend.body).toMatchObject({body: 'second version', liked_by_me: true, can_edit: false});
		const comments = await h.json(b.token, 'GET', `/v1/posts/${post.id}/comments`);
		expect(comments.body.comments).toHaveLength(1);
	});

	test('the history lists every version, newest first, with their times', async () => {
		const {a, b} = users(h, ['a', 'b']);
		h.fluxer.befriend(a.id, b.id);
		const post = await createPost(a.token, 'v1');
		const second = await edit(a.token, post.id, {body: 'v2'});
		const third = await edit(a.token, post.id, {body: 'v3'});

		const history = await h.json(b.token, 'GET', `/v1/posts/${post.id}/revisions`);
		expect(history.status).toBe(200);
		expect(history.body.post_id).toBe(post.id);
		expect(
			history.body.versions.map((v: {version: number; body: string; current: boolean}) => [
				v.version,
				v.body,
				v.current,
			]),
		).toEqual([
			[3, 'v3', true],
			[2, 'v2', false],
			[1, 'v1', false],
		]);
		const [v3, v2, v1] = history.body.versions;
		expect(v1.written_at).toBe(post.created_at);
		expect(v1.replaced_at).toBe(v2.written_at);
		expect(v2.written_at).toBe(second.body.edited_at);
		expect(v2.replaced_at).toBe(v3.written_at);
		expect(v3).toMatchObject({written_at: third.body.edited_at, replaced_at: null});
	});

	test('an unedited post has a one-entry history', async () => {
		const {a} = users(h, ['a']);
		const post = await createPost(a.token, 'only');
		const history = await h.json(a.token, 'GET', `/v1/posts/${post.id}/revisions`);
		expect(history.body.versions).toEqual([
			{version: 1, current: true, body: 'only', media: [], poll: null, written_at: post.created_at, replaced_at: null},
		]);
	});

	test('the same content is not a new version; a comment policy change alone is not either', async () => {
		const {a} = users(h, ['a']);
		const post = await createPost(a.token, 'same');
		const unchanged = await edit(a.token, post.id, {body: ' same '});
		expect(unchanged.status).toBe(200);
		expect(unchanged.body.edited_at).toBeNull();
		const policy = await edit(a.token, post.id, {comment_policy: 'nobody'});
		expect(policy.body).toMatchObject({comment_policy: 'nobody', edited_at: null});
		const history = await h.json(a.token, 'GET', `/v1/posts/${post.id}/revisions`);
		expect(history.body.versions).toHaveLength(1);
		// Together with a text change the policy is saved with the new version.
		const both = await edit(a.token, post.id, {body: 'changed', comment_policy: 'friends'});
		expect(both.body).toMatchObject({body: 'changed', comment_policy: 'friends'});
		expect(both.body.edited_at).not.toBeNull();
	});

	test('validation is the same as for new posts', async () => {
		const {a} = users(h, ['a']);
		const post = await createPost(a.token, 'valid');
		expect((await edit(a.token, post.id, {body: 'x'.repeat(51)})).body).toMatchObject({
			code: 'VALIDATION_FAILED',
			max_length: 50,
		});
		expect((await edit(a.token, post.id, {body: '   '})).status).toBe(400);
		expect((await edit(a.token, post.id, {})).status).toBe(400);
		expect((await edit(a.token, post.id, {body: 'ok', visibility: 'public'})).status).toBe(400);
		expect((await edit(a.token, post.id, {comment_policy: 'strangers'})).status).toBe(400);
		expect((await h.call(a.token, 'PATCH', `/v1/posts/${post.id}`, 'not json')).status).toBe(400);
		const history = await h.json(a.token, 'GET', `/v1/posts/${post.id}/revisions`);
		expect(history.body.versions).toHaveLength(1);
	});

	test('the number of kept versions is limited', async () => {
		const {a} = users(h, ['a']);
		const post = await createPost(a.token, 'v1');
		for (const body of ['v2', 'v3', 'v4']) {
			expect((await edit(a.token, post.id, {body})).status).toBe(200);
		}
		const refused = await edit(a.token, post.id, {body: 'v5'});
		expect(refused.status).toBe(409);
		expect(refused.body).toMatchObject({code: 'EDIT_LIMIT_REACHED', max_revisions: 3});
		// The policy can still be changed.
		expect((await edit(a.token, post.id, {comment_policy: 'nobody'})).status).toBe(200);
		expect((await h.json(a.token, 'GET', `/v1/posts/${post.id}`)).body.body).toBe('v4');
	});
});

describe('who may edit and see the history', () => {
	test('only the author edits; others get 403 or 404 like for deletion', async () => {
		const {a, friend, stranger} = users(h, ['a', 'friend', 'stranger']);
		h.fluxer.befriend(a.id, friend.id);
		const post = await createPost(a.token, 'mine');
		const byFriend = await edit(friend.token, post.id, {body: 'hijacked'});
		expect(byFriend.status).toBe(403);
		expect(byFriend.body.code).toBe('NOT_POST_AUTHOR');
		const byStranger = await edit(stranger.token, post.id, {body: 'hijacked'});
		expect(byStranger.status).toBe(404);
		expect(byStranger.body.code).toBe('POST_UNAVAILABLE');
		expect((await h.json(a.token, 'GET', `/v1/posts/${post.id}`)).body).toMatchObject({body: 'mine', edited_at: null});
	});

	test('the history follows canView: strangers, blocked users and deleted posts get 404', async () => {
		const {a, friend, stranger, blocker} = users(h, ['a', 'friend', 'stranger', 'blocker']);
		h.fluxer.befriend(a.id, friend.id);
		h.fluxer.befriend(a.id, blocker.id);
		const post = await createPost(a.token, 'v1');
		await edit(a.token, post.id, {body: 'v2'});
		expect((await h.json(friend.token, 'GET', `/v1/posts/${post.id}/revisions`)).status).toBe(200);
		expect((await h.json(stranger.token, 'GET', `/v1/posts/${post.id}/revisions`)).status).toBe(404);
		h.fluxer.block(blocker.id, a.id);
		expect((await h.json(blocker.token, 'GET', `/v1/posts/${post.id}/revisions`)).status).toBe(404);

		expect((await h.call(a.token, 'DELETE', `/v1/posts/${post.id}`)).status).toBe(204);
		expect((await h.json(a.token, 'GET', `/v1/posts/${post.id}/revisions`)).status).toBe(404);
		expect((await edit(a.token, post.id, {body: 'v3'})).status).toBe(404);
	});

	test('unknown ids are 404', async () => {
		const {a} = users(h, ['a']);
		expect((await edit(a.token, '123456789012345678', {body: 'x'})).status).toBe(404);
		expect((await h.json(a.token, 'GET', '/v1/posts/abc/revisions')).status).toBe(404);
	});
});

describe('images and edits', () => {
	test('removed images stay in the history; new and re-ordered images form the current version', async () => {
		const {a, b} = users(h, ['a', 'b']);
		h.fluxer.befriend(a.id, b.id);
		const [one, two, three] = [
			await uploadImage(a.token, 10),
			await uploadImage(a.token, 20),
			await uploadImage(a.token, 30),
		];
		const post = await createPost(a.token, 'pics', {media_ids: [one.id, two.id]});

		const edited = await edit(a.token, post.id, {media_ids: [three.id, two.id]});
		expect(edited.status).toBe(200);
		expect(mediaIds(edited.body.media)).toEqual([three.id, two.id]);
		expect(edited.body.edited_at).not.toBeNull();

		const feed = await h.json(b.token, 'GET', '/v1/feed');
		expect(mediaIds(feed.body.posts[0].media)).toEqual([three.id, two.id]);

		const history = await h.json(b.token, 'GET', `/v1/posts/${post.id}/revisions`);
		const [current, original] = history.body.versions;
		expect(mediaIds(current.media)).toEqual([three.id, two.id]);
		expect(mediaIds(original.media)).toEqual([one.id, two.id]);
		expect(original.media[0]).toMatchObject({type: 'image', mime: 'image/webp', width: 20, height: 10});
		// The removed image is still served through a freshly signed link.
		const removed = await h.call(b.token, 'GET', original.media[0].url.replace(/^\/social/u, ''));
		expect(removed.status).toBe(200);
		expect(removed.headers.get('Content-Type')).toBe('image/webp');

		// An image of an earlier version can be put back.
		const restored = await edit(a.token, post.id, {media_ids: [one.id]});
		expect(mediaIds(restored.body.media)).toEqual([one.id]);
	});

	test('text-only edits keep the images', async () => {
		const {a} = users(h, ['a']);
		const image = await uploadImage(a.token, 40);
		const post = await createPost(a.token, 'with image', {media_ids: [image.id]});
		const edited = await edit(a.token, post.id, {body: 'new text'});
		expect(mediaIds(edited.body.media)).toEqual([image.id]);
		const history = await h.json(a.token, 'GET', `/v1/posts/${post.id}/revisions`);
		expect(history.body.versions.map((v: {media: Array<{id: string}>}) => mediaIds(v.media))).toEqual([
			[image.id],
			[image.id],
		]);
	});

	test('removing every image needs text; foreign or used uploads roll the whole edit back', async () => {
		const {a, b} = users(h, ['a', 'b']);
		const mine = await uploadImage(a.token, 50);
		const theirs = await uploadImage(b.token, 60);
		const onlyImage = await createPost(a.token, '', {media_ids: [mine.id]});
		expect((await edit(a.token, onlyImage.id, {media_ids: []})).status).toBe(400);

		const other = await uploadImage(a.token, 70);
		const otherPost = await createPost(a.token, 'other', {media_ids: [other.id]});
		for (const media_ids of [[theirs.id], [other.id], ['123456789012345678']]) {
			const refused = await edit(a.token, onlyImage.id, {body: 'x', media_ids});
			expect(refused.status).toBe(400);
			expect(refused.body.code).toBe('VALIDATION_FAILED');
		}
		const after = await h.json(a.token, 'GET', `/v1/posts/${onlyImage.id}`);
		expect(after.body).toMatchObject({body: '', edited_at: null});
		expect(mediaIds(after.body.media)).toEqual([mine.id]);
		expect((await h.json(a.token, 'GET', `/v1/posts/${onlyImage.id}/revisions`)).body.versions).toHaveLength(1);
		expect(mediaIds((await h.json(a.token, 'GET', `/v1/posts/${otherPost.id}`)).body.media)).toEqual([other.id]);
		expect((await edit(a.token, onlyImage.id, {media_ids: [mine.id, mine.id, mine.id, mine.id]})).status).toBe(200);
		const tooMany = await Promise.all([uploadImage(a.token, 1), uploadImage(a.token, 2), uploadImage(a.token, 3)]);
		expect((await edit(a.token, onlyImage.id, {media_ids: [mine.id, ...mediaIds(tooMany)]})).body).toMatchObject({
			code: 'VALIDATION_FAILED',
			max_items: 3,
		});
	});

	test('deleting the post hides the detached images too, and cleanup removes them after retention', async () => {
		const {a} = users(h, ['a']);
		const [one, two] = [await uploadImage(a.token, 80), await uploadImage(a.token, 90)];
		const post = await createPost(a.token, 'pics', {media_ids: [one.id]});
		await edit(a.token, post.id, {media_ids: [two.id]});
		expect(h.storage.objects.size).toBe(2);
		// Detached images are not orphans: cleanup keeps them while the post lives.
		h.clock.now += 2 * 3600 * 1000;
		await h.db.query("UPDATE post_media SET created_at = now() - interval '2 days'");
		expect(await h.media.cleanup()).toBe(0);

		expect((await h.call(a.token, 'DELETE', `/v1/posts/${post.id}`)).status).toBe(204);
		const live = await h.db.query<{n: number}>(
			'SELECT count(*)::int AS n FROM post_media WHERE post_id = $1 AND deleted_at IS NULL',
			[post.id],
		);
		expect(live[0].n).toBe(0);
		await h.db.query("UPDATE post_media SET deleted_at = now() - interval '31 days' WHERE post_id = $1", [post.id]);
		expect(await h.media.cleanup()).toBe(2);
		expect(h.storage.objects.size).toBe(0);
	});
});

describe('edit rate limit', () => {
	test('edits are limited per user', async () => {
		const limited = await createHarness({SOCIAL_RATE_EDITS_PER_HOUR: '2'});
		try {
			const {a} = users(limited, ['a']);
			const created = await limited.json(a.token, 'POST', '/v1/posts', {body: 'v1'});
			for (const body of ['v2', 'v3']) {
				expect((await limited.json(a.token, 'PATCH', `/v1/posts/${created.body.id}`, {body})).status).toBe(200);
			}
			const refused = await limited.json(a.token, 'PATCH', `/v1/posts/${created.body.id}`, {body: 'v4'});
			expect(refused.status).toBe(429);
		} finally {
			await limited.db.close();
		}
	});
});

describe('migrations 2-3 on a phase 1 database', () => {
	test('existing posts and images keep working after the upgrade', async () => {
		const db = new PgliteDatabase();
		try {
			// The state a 20261128.x deployment leaves behind: only migration 1 applied, with data.
			await db.exec(`CREATE TABLE schema_migrations (id integer PRIMARY KEY, name text NOT NULL,
				applied_at timestamptz NOT NULL DEFAULT now())`);
			await db.exec(MIGRATIONS[0].sql);
			await db.query('INSERT INTO schema_migrations (id, name) VALUES ($1, $2)', [1, MIGRATIONS[0].name]);
			await db.query(`INSERT INTO posts (id, author_user_id, visibility, body) VALUES (10, 1, 'friends', 'old')`);
			await db.query(`INSERT INTO post_media (id, post_id, uploader_user_id, type, storage_key, mime, width, height, size)
				VALUES (20, 10, 1, 'image', 'media/1/20.webp', 'image/webp', 4, 4, 100)`);

			expect(await runMigrations(db)).toEqual([2, 3, 4, 5]);
			expect(await runMigrations(db)).toEqual([]);
			const [media] = await db.query<{detached_at: Date | null}>('SELECT detached_at FROM post_media WHERE id = 20');
			expect(media.detached_at).toBeNull();
			const revisions = await db.query('SELECT * FROM post_revisions');
			expect(revisions).toEqual([]);
			await expect(
				db.query(`INSERT INTO post_revisions (post_id, revision, body, media_snapshot, written_at)
					VALUES (10, 1, 'x', '{}'::jsonb, now())`),
			).rejects.toThrow();
		} finally {
			await db.close();
		}
	});
});
