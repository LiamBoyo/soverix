// SPDX-License-Identifier: AGPL-3.0-or-later

import sharp from 'sharp';
import {afterAll, beforeAll, beforeEach, describe, expect, test} from 'vitest';
import {loadConfig} from '../src/Config.ts';
import {errorForLog} from '../src/ErrorLog.ts';
import {BASE_ENV, createHarness, type Harness, users} from './support/Harness.ts';

// Findings of SECURITY-REVIEW-social-20261129.md and the owner decisions of 2026-11-29.

const OWNER_ID = '424242424242424242';
const DAY = 86_400_000;

let h: Harness;
let owner: {id: string; token: string};
beforeAll(async () => {
	h = await createHarness({
		SOCIAL_ADMIN_USER_IDS: OWNER_ID,
		SOCIAL_RATE_POSTS_PER_HOUR: '1000',
		SOCIAL_RATE_EDITS_PER_HOUR: '1000',
		SOCIAL_RATE_UPLOADS_PER_HOUR: '1000',
		SOCIAL_RATE_MODERATION_PER_HOUR: '1000',
	});
	owner = {id: OWNER_ID, token: h.fluxer.addUser(OWNER_ID)};
});
afterAll(async () => {
	await h.db.close();
});
beforeEach(async () => {
	await h.reset();
});

async function png() {
	return new Uint8Array(
		await sharp({create: {width: 4, height: 4, channels: 3, background: {r: 9, g: 9, b: 9}}})
			.png()
			.toBuffer(),
	);
}

const actions = async (token: string) =>
	(await h.json(token, 'GET', '/v1/mod/actions')).body.actions as Array<{
		action: string;
		target_id: string;
		details: Record<string, unknown> | null;
	}>;

describe('every admin endpoint answers 403 to non-admins and changes nothing', () => {
	const ID = '123456789012345678';
	const endpoints: Array<[string, string, unknown?]> = [
		['GET', '/v1/mod/reports'],
		['PATCH', `/v1/mod/reports/${ID}`, {status: 'dismissed'}],
		['POST', `/v1/mod/posts/${ID}/delete`, {}],
		['POST', `/v1/mod/comments/${ID}/delete`, {}],
		['GET', '/v1/mod/users'],
		['GET', `/v1/mod/users/${ID}`],
		['PUT', `/v1/mod/users/${ID}`, {can_post_public: true}],
		['GET', '/v1/mod/settings'],
		['PATCH', '/v1/mod/settings', {values: {post_max_length: 5}}],
		['GET', '/v1/mod/actions'],
		['GET', '/v1/mod/actions/actors'],
	];
	test.each(endpoints)('%s %s', async (method, path, body) => {
		const {alice} = users(h, ['alice']);
		const response = await h.json(alice.token, method, path, body);
		expect(response.status).toBe(403);
		expect(response.body.code).toBe('NOT_MODERATOR');
		expect(h.config.limits.postMaxLength).toBe(2000);
		expect(await h.db.query('SELECT 1 FROM user_permissions')).toEqual([]);
	});
});

describe('K2: revoking Everyone posting', () => {
	test('public posts become friends posts by default, and the count is logged', async () => {
		const {admin, alice, stranger} = users(h, ['admin', 'alice', 'stranger'], {staff: ['admin']});
		await h.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {can_post_public: true});
		const open = await h.json(alice.token, 'POST', '/v1/posts', {body: 'hello', visibility: 'public'});
		expect((await h.json(stranger.token, 'GET', `/v1/posts/${open.body.id}`)).status).toBe(200);

		await h.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {can_post_public: false});
		expect((await h.json(stranger.token, 'GET', `/v1/posts/${open.body.id}`)).status).toBe(404);
		expect((await h.json(alice.token, 'GET', `/v1/posts/${open.body.id}`)).body.visibility).toBe('friends');
		expect((await actions(admin.token))[0]).toMatchObject({action: 'revoke_public', details: {demoted_posts: 1}});
	});

	test('kept public posts cannot be edited without the right, only deleted', async () => {
		const {admin, alice} = users(h, ['admin', 'alice'], {staff: ['admin']});
		await h.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {can_post_public: true});
		const open = await h.json(alice.token, 'POST', '/v1/posts', {body: 'hello', visibility: 'public'});
		await h.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {
			can_post_public: false,
			demote_public_posts: false,
		});
		for (const patch of [{body: 'changed'}, {comment_policy: 'nobody'}]) {
			const edited = await h.json(alice.token, 'PATCH', `/v1/posts/${open.body.id}`, patch);
			expect(edited.status).toBe(403);
			expect(edited.body.code).toBe('PUBLIC_POSTING_NOT_ALLOWED');
		}
		expect((await h.json(alice.token, 'DELETE', `/v1/posts/${open.body.id}`)).status).toBe(204);
		expect((await actions(admin.token))[0]).toMatchObject({action: 'revoke_public', details: {demoted_posts: 0}});
	});
});

test('A1: a banned user cannot upload images', async () => {
	const {admin, alice} = users(h, ['admin', 'alice'], {staff: ['admin']});
	await h.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {ban: {duration: '1d', reason: 'spam'}});
	const upload = await h.upload(alice.token, await png());
	expect(upload.status).toBe(403);
	expect(upload.body.code).toBe('POSTING_BANNED');
	expect(await h.db.query('SELECT 1 FROM post_media')).toEqual([]);
});

describe('A2: admins, owners and bans', () => {
	test('a banned admin loses the admin rights, cannot lift the ban, and gets them back from an owner', async () => {
		const {admin} = users(h, ['admin'], {staff: ['admin']});
		expect((await h.json(admin.token, 'GET', '/v1/me')).body).toMatchObject({is_admin: true, is_owner: false});

		const banned = await h.json(owner.token, 'PUT', `/v1/mod/users/${admin.id}`, {
			ban: {duration: '7d', reason: 'abuse'},
		});
		expect(banned.body).toMatchObject({role: 'admin', posting_ban: {reason: 'abuse'}});
		expect((await h.json(admin.token, 'GET', '/v1/me')).body).toMatchObject({is_admin: false});
		expect((await h.json(admin.token, 'GET', '/v1/mod/reports')).status).toBe(403);
		const selfLift = await h.json(admin.token, 'PUT', `/v1/mod/users/${admin.id}`, {ban: null});
		expect(selfLift.status).toBe(403);
		expect(selfLift.body.code).toBe('NOT_MODERATOR');

		expect((await h.json(owner.token, 'PUT', `/v1/mod/users/${admin.id}`, {ban: null})).status).toBe(200);
		expect((await h.json(admin.token, 'GET', '/v1/mod/reports')).status).toBe(200);
		const log = await actions(owner.token);
		expect(log.map((entry) => entry.action)).toEqual(['unban', 'ban']);
		expect(log[1].details).toMatchObject({actor_role: 'owner', target_role: 'admin', duration: '7d'});
	});

	test('the admin rights come back by themselves when the ban runs out', async () => {
		const {admin} = users(h, ['admin'], {staff: ['admin']});
		await h.json(admin.token, 'GET', '/v1/me');
		await h.json(owner.token, 'PUT', `/v1/mod/users/${admin.id}`, {ban: {duration: '1d', reason: 'cool down'}});
		expect((await h.json(admin.token, 'GET', '/v1/mod/users')).status).toBe(403);
		h.clock.now += DAY + 1;
		expect((await h.json(admin.token, 'GET', '/v1/mod/users')).status).toBe(200);
	});

	test('only an owner bans or unbans an admin; refusals are logged', async () => {
		const {first, second, user} = users(h, ['first', 'second', 'user'], {staff: ['first', 'second']});
		await h.json(second.token, 'GET', '/v1/me');
		const refused = await h.json(first.token, 'PUT', `/v1/mod/users/${second.id}`, {
			ban: {duration: '1d', reason: 'x'},
		});
		expect(refused.status).toBe(403);
		expect(refused.body.code).toBe('ADMIN_BAN_REQUIRES_OWNER');
		expect((await h.json(second.token, 'GET', '/v1/mod/users')).status).toBe(200);

		await h.json(owner.token, 'PUT', `/v1/mod/users/${second.id}`, {ban: {duration: '1d', reason: 'y'}});
		const lift = await h.json(first.token, 'PUT', `/v1/mod/users/${second.id}`, {ban: null});
		expect(lift.body.code).toBe('ADMIN_BAN_REQUIRES_OWNER');

		// A regular user is banned and unbanned by any admin; an owner lifts any ban.
		await h.json(first.token, 'PUT', `/v1/mod/users/${user.id}`, {ban: {duration: '1d', reason: 'z'}});
		expect((await h.json(owner.token, 'PUT', `/v1/mod/users/${user.id}`, {ban: null})).status).toBe(200);

		const log = await actions(owner.token);
		expect(log.map((entry) => entry.action)).toEqual(['unban', 'ban', 'ban_denied', 'ban', 'ban_denied']);
		expect(log[4]).toMatchObject({
			target_id: second.id,
			details: {code: 'ADMIN_BAN_REQUIRES_OWNER', actor_role: 'admin', target_role: 'admin', lift: false},
		});
		expect(log[2].details).toMatchObject({code: 'ADMIN_BAN_REQUIRES_OWNER', lift: true});
	});

	test('owners cannot be banned, and an old ban row never applies to them', async () => {
		const {admin} = users(h, ['admin'], {staff: ['admin']});
		const refused = await h.json(admin.token, 'PUT', `/v1/mod/users/${OWNER_ID}`, {
			ban: {duration: 'permanent', reason: 'x'},
		});
		expect(refused.status).toBe(403);
		expect(refused.body.code).toBe('CANNOT_BAN_OWNER');
		expect((await actions(owner.token))[0]).toMatchObject({
			action: 'ban_denied',
			details: {code: 'CANNOT_BAN_OWNER', target_role: 'owner'},
		});

		await h.db.query(
			`INSERT INTO user_permissions (user_id, banned_at, ban_reason, updated_by) VALUES ($1, now(), 'old', 1)`,
			[OWNER_ID],
		);
		expect((await h.json(owner.token, 'GET', '/v1/me')).body).toMatchObject({is_owner: true, posting_ban: null});
		expect((await h.json(owner.token, 'POST', '/v1/posts', {body: 'still here'})).status).toBe(201);
		expect((await h.json(owner.token, 'GET', `/v1/mod/users/${OWNER_ID}`)).body.role).toBe('owner');
	});
});

test('A3: a revoked staff flag closes the admin routes within SOCIAL_ADMIN_RECHECK_SECONDS', async () => {
	const cached = await createHarness({SOCIAL_AUTH_CACHE_TTL_SECONDS: '60', SOCIAL_ADMIN_RECHECK_SECONDS: '15'});
	try {
		const {admin} = users(cached, ['admin'], {staff: ['admin']});
		expect((await cached.json(admin.token, 'GET', '/v1/mod/users')).status).toBe(200);
		cached.fluxer.setStaff(admin.id, false);
		cached.clock.now += 10_000;
		expect((await cached.json(admin.token, 'GET', '/v1/mod/users')).status).toBe(200);
		cached.clock.now += 6_000;
		expect((await cached.json(admin.token, 'GET', '/v1/mod/users')).status).toBe(403);
		expect(await cached.db.query('SELECT 1 FROM known_staff')).toEqual([]);
	} finally {
		await cached.db.close();
	}
});

test('A4: signed media links live 6 hours at most per window (12 hours in total)', () => {
	expect(() => loadConfig({...BASE_ENV, SOCIAL_MEDIA_URL_TTL_SECONDS: '21601'})).toThrow(
		/SOCIAL_MEDIA_URL_TTL_SECONDS/u,
	);
	expect(loadConfig({...BASE_ENV, SOCIAL_MEDIA_URL_TTL_SECONDS: '21600'}).media.urlTtlSeconds).toBe(21_600);
});

test('A5: the moderation log refuses UPDATE, DELETE and TRUNCATE', async () => {
	const {admin, alice} = users(h, ['admin', 'alice'], {staff: ['admin']});
	await h.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {can_post_public: true});
	for (const sql of ["UPDATE mod_actions SET reason = 'x'", 'DELETE FROM mod_actions', 'TRUNCATE mod_actions']) {
		await expect(h.db.query(sql), sql).rejects.toThrow(/append-only/u);
	}
	expect(await actions(admin.token)).toHaveLength(1);
});

test('A6: changing admin requests are limited per admin', async () => {
	const limited = await createHarness({SOCIAL_RATE_MODERATION_PER_HOUR: '2'});
	try {
		const {admin, alice} = users(limited, ['admin', 'alice'], {staff: ['admin']});
		const put = (value: boolean) =>
			limited.json(admin.token, 'PUT', `/v1/mod/users/${alice.id}`, {can_post_public: value});
		expect((await put(true)).status).toBe(200);
		expect((await put(false)).status).toBe(200);
		expect((await put(true)).status).toBe(429);
		// Reading stays possible.
		expect((await limited.json(admin.token, 'GET', '/v1/mod/users')).status).toBe(200);
	} finally {
		await limited.db.close();
	}
});

describe('A9: database values stay out of the error log', () => {
	test('a database error keeps the code and the schema names only', () => {
		const error = Object.assign(new Error('invalid input syntax for type bigint: "secret-value"'), {
			code: '22P02',
			severity: 'ERROR',
			detail: 'Key (email)=(someone@example.com) already exists.',
			where: 'SQL statement with secret-value',
			table: 'posts',
			routine: 'pg_strtoint64',
		});
		const logged = JSON.stringify(errorForLog(error));
		expect(logged).not.toMatch(/secret-value|someone@example\.com/u);
		expect(errorForLog(error)).toMatchObject({db_code: '22P02', db_table: 'posts', db_routine: 'pg_strtoint64'});
	});

	test('other errors keep their stack', () => {
		expect(errorForLog(new Error('boom')).error).toMatch(/^Error: boom/u);
		expect(errorForLog('text')).toEqual({error: 'text'});
	});
});
