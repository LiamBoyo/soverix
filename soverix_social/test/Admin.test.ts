// SPDX-License-Identifier: AGPL-3.0-or-later

import {afterAll, beforeAll, beforeEach, describe, expect, test} from 'vitest';
import {MIGRATIONS, runMigrations} from '../src/db/Migrations.ts';
import {SettingsService} from '../src/moderation/SettingsService.ts';
import {createHarness, type Harness, users} from './support/Harness.ts';
import {PgliteDatabase} from './support/PgliteDatabase.ts';

let h: Harness;
beforeAll(async () => {
	h = await createHarness({
		SOCIAL_RATE_POSTS_PER_HOUR: '1000',
		SOCIAL_RATE_COMMENTS_PER_10_MINUTES: '1000',
		SOCIAL_RATE_REPORTS_PER_HOUR: '1000',
		SOCIAL_RATE_EDITS_PER_HOUR: '1000',
	});
});
afterAll(async () => {
	await h.db.close();
});
beforeEach(async () => {
	await h.reset();
});

const DAY = 86_400_000;

function people() {
	const p = users(h, ['admin', 'alice', 'bob', 'stranger'], {staff: ['admin']});
	h.fluxer.befriend(p.alice.id, p.bob.id);
	return p;
}

async function post(token: string, body: string, extra: Record<string, unknown> = {}) {
	return await h.json(token, 'POST', '/v1/posts', {body, ...extra});
}

const ids = (page: {posts: Array<{id: string}>}) => page.posts.map((item) => item.id);

describe('me and preferences', () => {
	test('defaults, staff is admin, the feed choice is kept', async () => {
		const {admin, alice} = people();
		const me = await h.json(alice.token, 'GET', '/v1/me');
		expect(me.body).toEqual({
			user_id: alice.id,
			is_admin: false,
			is_owner: false,
			can_post_public: false,
			posting_ban: null,
			preferences: {default_feed: 'everyone'},
		});
		expect((await h.json(admin.token, 'GET', '/v1/me')).body).toMatchObject({is_admin: true, can_post_public: true});

		const saved = await h.json(alice.token, 'PUT', '/v1/settings/preferences', {default_feed: 'friends'});
		expect(saved.body).toEqual({default_feed: 'friends'});
		expect((await h.json(alice.token, 'GET', '/v1/me')).body.preferences).toEqual({default_feed: 'friends'});
		expect((await h.json(alice.token, 'PUT', '/v1/settings/preferences', {default_feed: 'all'})).status).toBe(400);
	});

	test('the admin page is for admins only; SOCIAL_ADMIN_USER_IDS adds admins', async () => {
		const {alice} = people();
		for (const path of ['/v1/mod/reports', '/v1/mod/users', '/v1/mod/settings', '/v1/mod/actions']) {
			const response = await h.json(alice.token, 'GET', path);
			expect(response.status, path).toBe(403);
			expect(response.body.code).toBe('NOT_MODERATOR');
		}
		const listed = await createHarness({SOCIAL_ADMIN_USER_IDS: '424242424242424242'});
		try {
			const token = listed.fluxer.addUser('424242424242424242');
			expect((await listed.json(token, 'GET', '/v1/mod/settings')).status).toBe(200);
		} finally {
			await listed.db.close();
		}
	});
});

describe('Everyone feed', () => {
	test('only admins and granted users post to Everyone; strangers see it there, not in Friends', async () => {
		const {admin, alice, bob, stranger} = people();
		expect((await post(alice.token, 'x', {visibility: 'public'})).status).toBe(403);
		const announcement = await post(admin.token, 'hello everyone', {visibility: 'public'});
		expect(announcement.status).toBe(201);
		expect(announcement.body.visibility).toBe('public');
		const friendsOnly = await post(alice.token, 'for friends');

		const everyone = await h.json(stranger.token, 'GET', '/v1/feed?scope=everyone');
		expect(ids(everyone.body)).toEqual([announcement.body.id]);
		expect(ids((await h.json(stranger.token, 'GET', '/v1/feed?scope=friends')).body)).toEqual([]);
		// Friends' friends-only posts are on Everyone too; an older client without scope gets Friends.
		expect(ids((await h.json(bob.token, 'GET', '/v1/feed?scope=everyone')).body)).toEqual([
			friendsOnly.body.id,
			announcement.body.id,
		]);
		expect(ids((await h.json(bob.token, 'GET', '/v1/feed')).body)).toEqual([friendsOnly.body.id]);

		// Anyone who sees it may comment (policy everyone) and like it.
		expect(
			(await h.json(stranger.token, 'POST', `/v1/posts/${announcement.body.id}/comments`, {body: 'hi'})).status,
		).toBe(201);
		expect((await h.json(stranger.token, 'PUT', `/v1/posts/${announcement.body.id}/like`)).status).toBe(200);
	});

	test('a stranger wall shows public posts only; blocks hide them', async () => {
		const {admin, alice, stranger} = people();
		await h.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {can_post_public: true});
		const open = await post(alice.token, 'open', {visibility: 'public'});
		await post(alice.token, 'closed');
		expect(ids((await h.json(stranger.token, 'GET', `/v1/users/${alice.id}/posts`)).body)).toEqual([open.body.id]);

		h.fluxer.block(alice.id, stranger.id);
		await h.json(alice.token, 'GET', '/v1/feed');
		expect(ids((await h.json(stranger.token, 'GET', '/v1/feed?scope=everyone')).body)).toEqual([]);
		expect(ids((await h.json(stranger.token, 'GET', `/v1/users/${alice.id}/posts`)).body)).toEqual([]);
		expect((await h.json(stranger.token, 'GET', `/v1/posts/${open.body.id}`)).status).toBe(404);
	});

	test('granting and revoking Everyone posting is logged', async () => {
		const {admin, alice} = people();
		const granted = await h.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {can_post_public: true});
		expect(granted.body).toMatchObject({user_id: alice.id, can_post_public: true, posting_ban: null});
		expect((await h.json(alice.token, 'GET', '/v1/me')).body.can_post_public).toBe(true);
		expect((await post(alice.token, 'x', {visibility: 'public'})).status).toBe(201);
		await h.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {can_post_public: false});
		expect((await post(alice.token, 'y', {visibility: 'public'})).status).toBe(403);

		const actions = await h.json(admin.token, 'GET', '/v1/mod/actions');
		expect(actions.body.actions.map((a: {action: string}) => a.action)).toEqual(['revoke_public', 'grant_public']);
		expect(actions.body.actions[0]).toMatchObject({actor_user_id: admin.id, target_type: 'user', target_id: alice.id});
	});
});

describe('posting bans', () => {
	test('a banned user cannot post, comment or edit, but may like, vote and report', async () => {
		const {admin, alice, bob} = people();
		const own = await post(alice.token, 'before the ban');
		const bobs = await post(bob.token, 'bob', {poll: {options: ['a', 'b']}});
		expect(
			(await h.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {ban: {duration: '7d', reason: ''}})).status,
		).toBe(400);
		const banned = await h.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {
			ban: {duration: '7d', reason: 'spam'},
		});
		expect(banned.body.posting_ban).toMatchObject({
			reason: 'spam',
			until: new Date(h.clock.now + 7 * DAY).toISOString(),
		});

		for (const [method, path, body] of [
			['POST', '/v1/posts', {body: 'x'}],
			['PATCH', `/v1/posts/${own.body.id}`, {body: 'edited'}],
			['POST', `/v1/posts/${bobs.body.id}/comments`, {body: 'c'}],
		] as const) {
			const response = await h.json(alice.token, method, path, body);
			expect(response.status, path).toBe(403);
			expect(response.body).toMatchObject({code: 'POSTING_BANNED', reason: 'spam'});
		}
		expect((await h.json(alice.token, 'PUT', `/v1/posts/${bobs.body.id}/like`)).status).toBe(200);
		expect(
			(
				await h.json(alice.token, 'POST', `/v1/polls/${bobs.body.poll.id}/votes`, {
					option_ids: [bobs.body.poll.options[0].id],
				})
			).status,
		).toBe(200);
		expect(
			(await h.json(alice.token, 'POST', '/v1/reports', {target_type: 'post', target_id: bobs.body.id, reason: 'spam'}))
				.status,
		).toBe(201);
		expect((await h.json(alice.token, 'GET', '/v1/me')).body.posting_ban.reason).toBe('spam');
		const list = await h.json(admin.token, 'GET', '/v1/mod/users');
		expect(list.body.users.map((u: {user_id: string}) => u.user_id)).toEqual([alice.id]);
	});

	test('a ban expires, can be lifted, and nobody bans themselves', async () => {
		const {admin, alice} = people();
		await h.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {ban: {duration: '1d', reason: 'cool down'}});
		expect((await post(alice.token, 'x')).status).toBe(403);
		h.clock.now += DAY + 1;
		expect((await post(alice.token, 'x')).status).toBe(201);
		expect((await h.json(admin.token, 'GET', '/v1/mod/users')).body.users).toEqual([]);

		await h.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {ban: {duration: 'permanent', reason: 'tos'}});
		expect((await h.json(alice.token, 'GET', '/v1/me')).body.posting_ban).toMatchObject({until: null, reason: 'tos'});
		await h.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {ban: null});
		expect((await post(alice.token, 'back')).status).toBe(201);

		expect(
			(await h.json(admin.token, 'PUT', `/v1/mod/users/${admin.id}`, {ban: {duration: '1d', reason: 'x'}})).status,
		).toBe(400);
		const actions = await h.json(admin.token, 'GET', '/v1/mod/actions');
		expect(actions.body.actions.map((a: {action: string}) => a.action)).toEqual(['unban', 'ban', 'ban']);
	});
});

describe('settings', () => {
	test('limits change at runtime, stay after a restart and reset to the env value', async () => {
		const {admin, alice} = people();
		const listed = await h.json(admin.token, 'GET', '/v1/mod/settings');
		expect(listed.body.settings.find((s: {key: string}) => s.key === 'post_max_length')).toMatchObject({
			value: 2000,
			default: 2000,
			overridden: false,
			min: 1,
			max: 10_000,
		});
		const changed = await h.json(admin.token, 'PATCH', '/v1/mod/settings', {values: {post_max_length: 10}});
		expect(changed.body.settings.find((s: {key: string}) => s.key === 'post_max_length')).toMatchObject({
			value: 10,
			overridden: true,
			updated_by: admin.id,
		});
		expect((await post(alice.token, '12345678901')).status).toBe(400);
		expect((await h.json(null, 'GET', '/v1/config')).body.post_max_length).toBe(10);

		// A fresh service (a restart) applies the stored override to its own limits.
		const limits = {...h.config.limits};
		const rules = {...h.config.rateLimits};
		await new SettingsService(h.db, limits, rules).load();
		expect(limits.postMaxLength).toBe(10);

		const bad = await h.json(admin.token, 'PATCH', '/v1/mod/settings', {
			values: {comment_max_length: 5, post_max_length: 0},
		});
		expect(bad.status).toBe(400);
		expect(bad.body.field).toBe('post_max_length');
		// Nothing of a rejected request is applied.
		expect(h.config.limits.commentMaxLength).toBe(1000);
		expect((await h.json(admin.token, 'PATCH', '/v1/mod/settings', {values: {nope: 1}})).status).toBe(400);

		await h.json(admin.token, 'PATCH', '/v1/mod/settings', {values: {post_max_length: null}});
		expect(h.config.limits.postMaxLength).toBe(2000);
		const actions = await h.json(admin.token, 'GET', '/v1/mod/actions');
		expect(actions.body.actions[0]).toMatchObject({action: 'update_settings', details: {post_max_length: [10, 2000]}});
	});

	test('rate limits change at runtime', async () => {
		const {admin, alice} = people();
		await h.json(admin.token, 'PATCH', '/v1/mod/settings', {values: {rate_posts_per_hour: 1}});
		try {
			expect((await post(alice.token, 'one')).status).toBe(201);
			expect((await post(alice.token, 'two')).status).toBe(429);
		} finally {
			await h.json(admin.token, 'PATCH', '/v1/mod/settings', {values: {rate_posts_per_hour: null}});
		}
	});
});

describe('reports', () => {
	test('reporting a post and a comment; duplicates, own content and invisible content', async () => {
		const {admin, alice, bob, stranger} = people();
		const bobs = await post(bob.token, 'rude post');
		const comment = await h.json(bob.token, 'POST', `/v1/posts/${bobs.body.id}/comments`, {body: 'rude comment'});
		const first = await h.json(alice.token, 'POST', '/v1/reports', {
			target_type: 'post',
			target_id: bobs.body.id,
			reason: 'harassment',
			note: ' mean ',
		});
		expect(first.status).toBe(201);
		const again = await h.json(alice.token, 'POST', '/v1/reports', {
			target_type: 'post',
			target_id: bobs.body.id,
			reason: 'spam',
		});
		expect(again.body.id).toBe(first.body.id);
		expect(
			(
				await h.json(alice.token, 'POST', '/v1/reports', {
					target_type: 'post',
					target_id: bobs.body.id,
					reason: 'other',
				})
			).status,
		).toBe(400);
		const own = await h.json(bob.token, 'POST', '/v1/reports', {
			target_type: 'post',
			target_id: bobs.body.id,
			reason: 'spam',
		});
		expect(own.body.code).toBe('CANNOT_REPORT_OWN');
		const hidden = await h.json(stranger.token, 'POST', '/v1/reports', {
			target_type: 'post',
			target_id: bobs.body.id,
			reason: 'spam',
		});
		expect(hidden.status).toBe(404);
		expect(
			(
				await h.json(alice.token, 'POST', '/v1/reports', {
					target_type: 'comment',
					target_id: comment.body.id,
					reason: 'other',
					note: 'insults',
				})
			).status,
		).toBe(201);

		const queue = await h.json(admin.token, 'GET', '/v1/mod/reports');
		expect(queue.body.reports).toHaveLength(2);
		const postReport = queue.body.reports.find((r: {target_type: string}) => r.target_type === 'post');
		expect(postReport).toMatchObject({
			reason: 'harassment',
			note: 'mean',
			reporter_id: alice.id,
			target_author_id: bob.id,
			status: 'open',
			open_reports: 1,
			target: {body: 'rude post', deleted: false},
		});
	});

	test('handling: dismiss once, moderator deletes resolve open reports and are logged', async () => {
		const {admin, alice, bob} = people();
		const bobs = await post(bob.token, 'bad');
		const comment = await h.json(bob.token, 'POST', `/v1/posts/${bobs.body.id}/comments`, {body: 'worse'});
		const report = await h.json(alice.token, 'POST', '/v1/reports', {
			target_type: 'comment',
			target_id: comment.body.id,
			reason: 'spam',
		});
		const dismissed = await h.json(admin.token, 'PATCH', `/v1/mod/reports/${report.body.id}`, {status: 'dismissed'});
		expect(dismissed.body).toMatchObject({status: 'dismissed', handled_by: admin.id});
		expect((await h.json(admin.token, 'PATCH', `/v1/mod/reports/${report.body.id}`, {status: 'resolved'})).status).toBe(
			409,
		);

		const postReport = await h.json(alice.token, 'POST', '/v1/reports', {
			target_type: 'post',
			target_id: bobs.body.id,
			reason: 'nsfw',
		});
		// An admin deletes any comment and any post, even one they cannot otherwise see.
		expect(
			(await h.json(admin.token, 'POST', `/v1/mod/comments/${comment.body.id}/delete`, {reason: 'spam'})).status,
		).toBe(204);
		expect((await h.json(admin.token, 'POST', `/v1/mod/posts/${bobs.body.id}/delete`, {reason: 'nsfw'})).status).toBe(
			204,
		);
		expect((await h.json(admin.token, 'POST', `/v1/mod/posts/${bobs.body.id}/delete`, {})).status).toBe(204);
		expect((await h.json(alice.token, 'GET', `/v1/posts/${bobs.body.id}`)).status).toBe(404);

		const resolved = await h.json(admin.token, 'GET', '/v1/mod/reports?status=resolved');
		expect(resolved.body.reports).toEqual([
			expect.objectContaining({
				id: postReport.body.id,
				resolution: 'content_deleted',
				target: expect.objectContaining({deleted: true}),
			}),
		]);
		expect((await h.json(admin.token, 'GET', '/v1/mod/reports')).body.reports).toEqual([]);
		const actions = await h.json(admin.token, 'GET', '/v1/mod/actions');
		expect(actions.body.actions.map((a: {action: string}) => a.action)).toEqual([
			'delete_post',
			'delete_comment',
			'dismiss_report',
		]);
		expect((await h.json(alice.token, 'POST', `/v1/mod/posts/${bobs.body.id}/delete`, {})).status).toBe(403);
	});
});

describe('admin page helpers', () => {
	test('open report count on /me for admins, the log filters by action and admin', async () => {
		const p = users(h, ['admin', 'second', 'alice', 'bob'], {staff: ['admin', 'second']});
		h.fluxer.befriend(p.alice.id, p.bob.id);
		const bobs = await post(p.bob.token, 'x');
		await h.json(p.alice.token, 'POST', '/v1/reports', {target_type: 'post', target_id: bobs.body.id, reason: 'spam'});
		expect((await h.json(p.admin.token, 'GET', '/v1/me')).body.open_reports).toBe(1);
		expect((await h.json(p.alice.token, 'GET', '/v1/me')).body).not.toHaveProperty('open_reports');

		await h.json(p.admin.token, 'PUT', `/v1/mod/users/${p.alice.id}`, {can_post_public: true});
		await h.json(p.second.token, 'PUT', `/v1/mod/users/${p.bob.id}`, {ban: {duration: '1d', reason: 'r'}});
		await h.json(p.second.token, 'POST', `/v1/mod/posts/${bobs.body.id}/delete`, {});
		expect((await h.json(p.admin.token, 'GET', '/v1/me')).body.open_reports).toBe(0);

		const names = (body: {actions: Array<{action: string}>}) => body.actions.map((a) => a.action);
		expect(names((await h.json(p.admin.token, 'GET', '/v1/mod/actions?action=ban,delete_post')).body)).toEqual([
			'delete_post',
			'ban',
		]);
		expect(names((await h.json(p.admin.token, 'GET', `/v1/mod/actions?actor_id=${p.admin.id}`)).body)).toEqual([
			'grant_public',
		]);
		expect((await h.json(p.admin.token, 'GET', '/v1/mod/actions?action=nope')).status).toBe(400);
		expect((await h.json(p.admin.token, 'GET', '/v1/mod/actions/actors')).body.actors).toEqual([
			p.second.id,
			p.admin.id,
		]);
		expect((await h.json(p.alice.token, 'GET', '/v1/mod/actions/actors')).status).toBe(403);
	});
});

describe('migrations 4-5 on a phase 3 database', () => {
	test('existing posts keep working after the upgrade', async () => {
		const db = new PgliteDatabase();
		try {
			await db.exec(`CREATE TABLE schema_migrations (id integer PRIMARY KEY, name text NOT NULL,
				applied_at timestamptz NOT NULL DEFAULT now())`);
			for (const migration of MIGRATIONS.slice(0, 3)) {
				await db.exec(migration.sql);
				await db.query('INSERT INTO schema_migrations (id, name) VALUES ($1, $2)', [migration.id, migration.name]);
			}
			await db.query(`INSERT INTO posts (id, author_user_id, visibility, body) VALUES (10, 1, 'friends', 'kept')`);
			expect(await runMigrations(db)).toEqual([4, 5]);
			expect(await runMigrations(db)).toEqual([]);
			expect(await db.query('SELECT body FROM posts')).toEqual([{body: 'kept'}]);
			await expect(
				db.query(`INSERT INTO reports (id, target_type, target_id, post_id, target_author_id, reporter_id, reason)
					VALUES (1, 'post', 10, 10, 1, 2, 'rude')`),
			).rejects.toThrow();
		} finally {
			await db.close();
		}
	});
});
