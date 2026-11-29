// SPDX-License-Identifier: AGPL-3.0-or-later

import {afterAll, beforeAll, beforeEach, describe, expect, test} from 'vitest';
import {MIGRATIONS, runMigrations} from '../src/db/Migrations.ts';
import {createHarness, type Harness, users} from './support/Harness.ts';
import {PgliteDatabase} from './support/PgliteDatabase.ts';

let h: Harness;
beforeAll(async () => {
	h = await createHarness({
		SOCIAL_RATE_POSTS_PER_HOUR: '1000',
		SOCIAL_RATE_EDITS_PER_HOUR: '1000',
		SOCIAL_RATE_VOTES_PER_HOUR: '1000',
		SOCIAL_POLL_OPTION_MAX_LENGTH: '10',
	});
});
afterAll(async () => {
	await h.db.close();
});
beforeEach(async () => {
	await h.reset();
});

const HOUR = 3_600_000;
const inMs = (ms: number) => new Date(h.clock.now + ms).toISOString();

function poll(options: Array<string>, extra: Record<string, unknown> = {}) {
	return {options, ...extra};
}

async function createPoll(token: string, body: string, pollBody: Record<string, unknown>) {
	const response = await h.json(token, 'POST', '/v1/posts', {body, poll: pollBody});
	expect(response.status).toBe(201);
	return response.body;
}

async function vote(token: string, pollId: string, optionIds: Array<string>) {
	return await h.json(token, 'POST', `/v1/polls/${pollId}/votes`, {option_ids: optionIds});
}

function friends() {
	const people = users(h, ['author', 'friend', 'other']);
	h.fluxer.befriend(people.author.id, people.friend.id);
	h.fluxer.befriend(people.author.id, people.other.id);
	return people;
}

describe('creating', () => {
	test('a post with a poll; the author sees the results, a friend not before voting', async () => {
		const {author, friend} = friends();
		const post = await createPoll(author.token, 'Pizza or pasta?', poll([' Pizza ', 'Pasta']));
		expect(post.poll).toMatchObject({
			multiple_choice: false,
			show_voters: false,
			ends_at: null,
			closed: false,
			closed_at: null,
			results_visible: true,
			voter_count: 0,
			my_option_ids: [],
			can_vote: true,
			can_close: true,
			can_edit: true,
		});
		expect(post.poll.options.map((o: {label: string}) => o.label)).toEqual(['Pizza', 'Pasta']);
		expect(post.poll.options[0].vote_count).toBe(0);

		const seen = await h.json(friend.token, 'GET', `/v1/posts/${post.id}`);
		expect(seen.body.poll).toMatchObject({
			results_visible: false,
			voter_count: null,
			can_close: false,
			can_edit: false,
		});
		expect(seen.body.poll.options.every((o: {vote_count: number | null}) => o.vote_count === null)).toBe(true);
	});

	test('a poll alone is a valid post; posts without a poll have poll: null', async () => {
		const {author} = friends();
		const post = await createPoll(author.token, '', poll(['a', 'b']));
		expect(post.body).toBe('');
		const plain = await h.json(author.token, 'POST', '/v1/posts', {body: 'text'});
		expect(plain.body.poll).toBeNull();
		const empty = await h.json(author.token, 'POST', '/v1/posts', {body: '', poll: null});
		expect(empty.status).toBe(400);
	});

	test('2-10 options, not empty, not too long, distinct', async () => {
		const {author} = friends();
		const cases: Array<[Array<string>, string]> = [
			[['only'], 'poll.options'],
			[Array.from({length: 11}, (_, i) => `o${i}`), 'poll.options'],
			[['a', '  '], 'poll.options.1'],
			[['a', 'x'.repeat(11)], 'poll.options.1'],
			[['Same', 'same'], 'poll.options.1'],
		];
		for (const [options, field] of cases) {
			const response = await h.json(author.token, 'POST', '/v1/posts', {body: 'q', poll: poll(options)});
			expect(response.status, options.join('|')).toBe(400);
			expect(response.body.field).toBe(field);
		}
		const ten = await h.json(author.token, 'POST', '/v1/posts', {
			body: 'q',
			poll: poll(Array.from({length: 10}, (_, i) => `o${i}`)),
		});
		expect(ten.status).toBe(201);
		const total = await h.db.query<{n: number}>('SELECT count(*)::int AS n FROM polls');
		expect(total[0].n).toBe(1);
	});

	test('the deadline is between 5 minutes and 30 days', async () => {
		const {author} = friends();
		for (const ms of [60_000, 31 * 24 * HOUR]) {
			const response = await h.json(author.token, 'POST', '/v1/posts', {
				body: 'q',
				poll: poll(['a', 'b'], {ends_at: inMs(ms)}),
			});
			expect(response.status).toBe(400);
			expect(response.body.field).toBe('poll.ends_at');
		}
		for (const ms of [5 * 60_000, 30 * 24 * HOUR]) {
			const response = await h.json(author.token, 'POST', '/v1/posts', {
				body: 'q',
				poll: poll(['a', 'b'], {ends_at: inMs(ms)}),
			});
			expect(response.status).toBe(201);
		}
		const bad = await h.json(author.token, 'POST', '/v1/posts', {body: 'q', poll: poll(['a', 'b'], {ends_at: 'soon'})});
		expect(bad.status).toBe(400);
	});
});

describe('voting', () => {
	test('single choice: a vote replaces the previous one and shows the results', async () => {
		const {author, friend, other} = friends();
		const post = await createPoll(author.token, 'q', poll(['a', 'b']));
		const [a, b] = post.poll.options.map((o: {id: string}) => o.id);

		const first = await vote(friend.token, post.poll.id, [a]);
		expect(first.status).toBe(200);
		expect(first.body.id).toBe(post.id);
		expect(first.body.poll).toMatchObject({results_visible: true, voter_count: 1, my_option_ids: [a]});
		expect((await vote(friend.token, post.poll.id, [a, b])).status).toBe(400);
		const changed = await vote(friend.token, post.poll.id, [b]);
		expect(changed.body.poll.my_option_ids).toEqual([b]);
		expect(changed.body.poll.options.map((o: {vote_count: number}) => o.vote_count)).toEqual([0, 1]);

		// Someone who has not voted still sees no numbers.
		const stranger = await h.json(other.token, 'GET', `/v1/posts/${post.id}`);
		expect(stranger.body.poll.voter_count).toBeNull();
	});

	test('multiple choice: the voter count is distinct users', async () => {
		const {author, friend, other} = friends();
		const post = await createPoll(author.token, 'q', poll(['a', 'b', 'c'], {multiple_choice: true}));
		const [a, b, c] = post.poll.options.map((o: {id: string}) => o.id);
		await vote(friend.token, post.poll.id, [a, b]);
		const second = await vote(other.token, post.poll.id, [b, c, c]);
		expect(second.body.poll.voter_count).toBe(2);
		expect(second.body.poll.options.map((o: {vote_count: number}) => o.vote_count)).toEqual([1, 2, 1]);
		expect((await vote(other.token, post.poll.id, [])).status).toBe(400);
	});

	test('withdrawing a vote hides the results again', async () => {
		const {author, friend} = friends();
		const post = await createPoll(author.token, 'q', poll(['a', 'b']));
		await vote(friend.token, post.poll.id, [post.poll.options[0].id]);
		const withdrawn = await h.json(friend.token, 'DELETE', `/v1/polls/${post.poll.id}/votes`);
		expect(withdrawn.status).toBe(200);
		expect(withdrawn.body.poll).toMatchObject({my_option_ids: [], results_visible: false});
		const mine = await h.json(author.token, 'GET', `/v1/posts/${post.id}`);
		expect(mine.body.poll.voter_count).toBe(0);
	});

	test('an option of another poll is rejected', async () => {
		const {author, friend} = friends();
		const first = await createPoll(author.token, 'q1', poll(['a', 'b']));
		const second = await createPoll(author.token, 'q2', poll(['c', 'd']));
		const response = await vote(friend.token, first.poll.id, [second.poll.options[0].id]);
		expect(response.status).toBe(400);
		expect(response.body.field).toBe('option_ids');
	});

	test('nobody votes on a post they cannot see', async () => {
		const {author, friend} = friends();
		const {stranger} = users(h, ['stranger']);
		const post = await createPoll(author.token, 'q', poll(['a', 'b']));
		const option = post.poll.options[0].id;
		expect((await vote(stranger.token, post.poll.id, [option])).status).toBe(404);

		h.fluxer.block(friend.id, author.id);
		expect((await vote(friend.token, post.poll.id, [option])).status).toBe(404);

		await h.json(author.token, 'DELETE', `/v1/posts/${post.id}`);
		expect((await vote(author.token, post.poll.id, [option])).status).toBe(404);
		expect((await vote(author.token, '123456789', [option])).status).toBe(404);
	});

	test('votes of blocked users are left out of the counts and the voter list', async () => {
		const {author, friend, other} = friends();
		const post = await createPoll(author.token, 'q', poll(['a', 'b'], {show_voters: true}));
		const a = post.poll.options[0].id;
		await vote(friend.token, post.poll.id, [a]);
		await vote(other.token, post.poll.id, [a]);
		h.fluxer.block(friend.id, other.id);
		// The block snapshot of `other` is only known once `other` uses Social; friend's own fetch knows it.
		const seen = await h.json(friend.token, 'GET', `/v1/posts/${post.id}`);
		expect(seen.body.poll.voter_count).toBe(1);
		expect(seen.body.poll.options[0].vote_count).toBe(1);
		const voters = await h.json(friend.token, 'GET', `/v1/polls/${post.poll.id}/votes?option_id=${a}`);
		expect(voters.body.users.map((u: {user_id: string}) => u.user_id)).toEqual([friend.id]);
		const forAuthor = await h.json(author.token, 'GET', `/v1/posts/${post.id}`);
		expect(forAuthor.body.poll.voter_count).toBe(2);
	});

	test('votes are rate limited', async () => {
		const limited = await createHarness({SOCIAL_RATE_VOTES_PER_HOUR: '2'});
		try {
			const {author, friend} = users(limited, ['author', 'friend']);
			limited.fluxer.befriend(author.id, friend.id);
			const created = await limited.json(author.token, 'POST', '/v1/posts', {body: 'q', poll: poll(['a', 'b'])});
			const pollId = created.body.poll.id;
			const option = created.body.poll.options[0].id;
			const send = () => limited.json(friend.token, 'POST', `/v1/polls/${pollId}/votes`, {option_ids: [option]});
			expect((await send()).status).toBe(200);
			expect((await limited.json(friend.token, 'DELETE', `/v1/polls/${pollId}/votes`)).status).toBe(200);
			expect((await send()).status).toBe(429);
		} finally {
			await limited.db.close();
		}
	});

	test('two concurrent single-choice votes of one user leave one vote', async () => {
		const {author, friend} = friends();
		const post = await createPoll(author.token, 'q', poll(['a', 'b']));
		const [a, b] = post.poll.options.map((o: {id: string}) => o.id);
		await Promise.all([vote(friend.token, post.poll.id, [a]), vote(friend.token, post.poll.id, [b])]);
		const rows = await h.db.query('SELECT 1 FROM poll_votes WHERE poll_id = $1', [post.poll.id]);
		expect(rows).toHaveLength(1);
	});
});

describe('closing', () => {
	test('after the deadline nobody votes and everyone sees the results', async () => {
		const {author, friend, other} = friends();
		const post = await createPoll(author.token, 'q', poll(['a', 'b'], {ends_at: inMs(HOUR)}));
		await vote(friend.token, post.poll.id, [post.poll.options[0].id]);
		h.clock.now += HOUR + 1;
		const late = await vote(other.token, post.poll.id, [post.poll.options[1].id]);
		expect(late.status).toBe(409);
		expect(late.body.code).toBe('POLL_CLOSED');
		expect((await h.json(friend.token, 'DELETE', `/v1/polls/${post.poll.id}/votes`)).status).toBe(409);
		const seen = await h.json(other.token, 'GET', `/v1/posts/${post.id}`);
		expect(seen.body.poll).toMatchObject({
			closed: true,
			closed_at: post.poll.ends_at,
			results_visible: true,
			voter_count: 1,
			can_vote: false,
		});
	});

	test('the author closes the poll early; only the author may', async () => {
		const {author, friend, other} = friends();
		const post = await createPoll(author.token, 'q', poll(['a', 'b'], {ends_at: inMs(24 * HOUR)}));
		await vote(friend.token, post.poll.id, [post.poll.options[1].id]);
		const refused = await h.json(friend.token, 'POST', `/v1/polls/${post.poll.id}/close`);
		expect(refused.status).toBe(403);
		expect(refused.body.code).toBe('NOT_POST_AUTHOR');

		h.clock.now += 1000;
		const closed = await h.json(author.token, 'POST', `/v1/polls/${post.poll.id}/close`);
		expect(closed.status).toBe(200);
		expect(closed.body.poll).toMatchObject({closed: true, can_close: false, can_vote: false, can_edit: false});
		expect(closed.body.poll.closed_at).toBe(new Date(h.clock.now).toISOString());
		// Closing again changes nothing.
		const again = await h.json(author.token, 'POST', `/v1/polls/${post.poll.id}/close`);
		expect(again.body.poll.closed_at).toBe(closed.body.poll.closed_at);

		expect((await vote(other.token, post.poll.id, [post.poll.options[0].id])).status).toBe(409);
		const seen = await h.json(other.token, 'GET', `/v1/posts/${post.id}`);
		expect(seen.body.poll).toMatchObject({results_visible: true, voter_count: 1});
		const stranger = users(h, ['stranger']).stranger;
		expect((await h.json(stranger.token, 'POST', `/v1/polls/${post.poll.id}/close`)).status).toBe(404);
	});
});

describe('voters', () => {
	test('hidden when the author keeps them private, and until the viewer voted', async () => {
		const {author, friend, other} = friends();
		const secret = await createPoll(author.token, 'q', poll(['a', 'b']));
		await vote(friend.token, secret.poll.id, [secret.poll.options[0].id]);
		const hidden = await h.json(
			author.token,
			'GET',
			`/v1/polls/${secret.poll.id}/votes?option_id=${secret.poll.options[0].id}`,
		);
		expect(hidden.status).toBe(403);
		expect(hidden.body.code).toBe('POLL_VOTERS_HIDDEN');

		const open = await createPoll(author.token, 'q', poll(['a', 'b'], {show_voters: true}));
		const a = open.poll.options[0].id;
		await vote(friend.token, open.poll.id, [a]);
		const beforeVoting = await h.json(other.token, 'GET', `/v1/polls/${open.poll.id}/votes?option_id=${a}`);
		expect(beforeVoting.status).toBe(403);
		expect(beforeVoting.body.code).toBe('POLL_RESULTS_HIDDEN');
		const list = await h.json(author.token, 'GET', `/v1/polls/${open.poll.id}/votes?option_id=${a}`);
		expect(list.body).toMatchObject({users: [{user_id: friend.id}], next_offset: null});
		const wrongOption = await h.json(
			author.token,
			'GET',
			`/v1/polls/${open.poll.id}/votes?option_id=${secret.poll.options[0].id}`,
		);
		expect(wrongOption.status).toBe(400);
	});
});

describe('editing', () => {
	test('before the first vote the options change and the old ones stay in the history', async () => {
		const {author, friend} = friends();
		const post = await createPoll(author.token, 'q', poll(['a', 'b']));
		const edited = await h.json(author.token, 'PATCH', `/v1/posts/${post.id}`, {
			poll: poll(['a', 'b', 'c'], {multiple_choice: true}),
		});
		expect(edited.status).toBe(200);
		expect(edited.body.edited_at).not.toBeNull();
		expect(edited.body.poll.multiple_choice).toBe(true);
		expect(edited.body.poll.options.map((o: {label: string}) => o.label)).toEqual(['a', 'b', 'c']);

		const history = await h.json(friend.token, 'GET', `/v1/posts/${post.id}/revisions`);
		expect(history.body.versions.map((v: {poll: {options: Array<{label: string}>}}) => v.poll.options.length)).toEqual([
			3, 2,
		]);

		await vote(friend.token, post.poll.id, [edited.body.poll.options[0].id]);
		const frozen = await h.json(author.token, 'PATCH', `/v1/posts/${post.id}`, {poll: poll(['x', 'y'])});
		expect(frozen.status).toBe(409);
		expect(frozen.body.code).toBe('POLL_HAS_VOTES');
		const mine = await h.json(author.token, 'GET', `/v1/posts/${post.id}`);
		expect(mine.body.poll.can_edit).toBe(false);
		// The text can still change; the poll and its votes stay.
		const text = await h.json(author.token, 'PATCH', `/v1/posts/${post.id}`, {body: 'new question'});
		expect(text.status).toBe(200);
		expect(text.body.poll.voter_count).toBe(1);
		const after = await h.json(friend.token, 'GET', `/v1/posts/${post.id}/revisions`);
		expect(after.body.versions[1].poll.options.map((o: {label: string}) => o.label)).toEqual(['a', 'b', 'c']);
	});

	test('poll settings alone are not a new version; a comment policy change keeps the poll', async () => {
		const {author} = friends();
		const post = await createPoll(author.token, 'q', poll(['a', 'b']));
		const settings = await h.json(author.token, 'PATCH', `/v1/posts/${post.id}`, {
			poll: poll(['a', 'b'], {show_voters: true, ends_at: inMs(HOUR)}),
		});
		expect(settings.body).toMatchObject({edited_at: null, poll: {show_voters: true}});
		expect(settings.body.poll.ends_at).not.toBeNull();
		const policy = await h.json(author.token, 'PATCH', `/v1/posts/${post.id}`, {comment_policy: 'nobody'});
		expect(policy.body).toMatchObject({edited_at: null, comment_policy: 'nobody', poll: {show_voters: true}});
		const history = await h.json(author.token, 'GET', `/v1/posts/${post.id}/revisions`);
		expect(history.body.versions).toHaveLength(1);
	});

	test('a poll is not added later, and a closed poll does not change', async () => {
		const {author} = friends();
		const plain = await h.json(author.token, 'POST', '/v1/posts', {body: 'text'});
		const added = await h.json(author.token, 'PATCH', `/v1/posts/${plain.body.id}`, {poll: poll(['a', 'b'])});
		expect(added.status).toBe(400);
		expect(added.body.field).toBe('poll');

		const post = await createPoll(author.token, 'q', poll(['a', 'b']));
		await h.json(author.token, 'POST', `/v1/polls/${post.poll.id}/close`);
		const closed = await h.json(author.token, 'PATCH', `/v1/posts/${post.id}`, {poll: poll(['c', 'd'])});
		expect(closed.status).toBe(409);
		expect(closed.body.code).toBe('POLL_CLOSED');
	});
});

test('config tells the client the poll limits', async () => {
	const config = await h.json(null, 'GET', '/v1/config');
	expect(config.body.poll).toEqual({
		min_options: 2,
		max_options: 10,
		option_max_length: 10,
		min_duration_seconds: 300,
		max_duration_seconds: 30 * 86_400,
	});
});

describe('migrations 3-4 on a phase 2 database', () => {
	test('existing posts and revisions keep working after the upgrade', async () => {
		const db = new PgliteDatabase();
		try {
			// The state a 20261129.2 deployment leaves behind: migrations 1-2 applied, with data.
			await db.exec(`CREATE TABLE schema_migrations (id integer PRIMARY KEY, name text NOT NULL,
				applied_at timestamptz NOT NULL DEFAULT now())`);
			for (const migration of MIGRATIONS.slice(0, 2)) {
				await db.exec(migration.sql);
				await db.query('INSERT INTO schema_migrations (id, name) VALUES ($1, $2)', [migration.id, migration.name]);
			}
			await db.query(`INSERT INTO posts (id, author_user_id, visibility, body) VALUES (10, 1, 'friends', 'new')`);
			await db.query(`INSERT INTO post_revisions (post_id, revision, body, written_at) VALUES (10, 1, 'old', now())`);

			expect(await runMigrations(db)).toEqual([3, 4, 5]);
			expect(await runMigrations(db)).toEqual([]);
			const [post] = await db.query<{poll_id: string | null; body: string}>('SELECT poll_id, body FROM posts');
			expect(post).toEqual({poll_id: null, body: 'new'});
			const [revision] = await db.query<{poll_snapshot: unknown}>('SELECT poll_snapshot FROM post_revisions');
			expect(revision.poll_snapshot).toBeNull();
			await expect(db.query('UPDATE posts SET poll_id = 99 WHERE id = 10')).rejects.toThrow();
		} finally {
			await db.close();
		}
	});
});
