// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Viewer} from '../auth/AuthService.ts';
import type {SocialConfig} from '../Config.ts';
import type {Queryable} from '../db/Database.ts';
import {Errors} from '../Errors.ts';
import type {SnowflakeGenerator} from '../Snowflake.ts';
import {textLength} from '../Text.ts';

/** Fixed by SOVERIX-SOCIAL-SPEC.md ("Szavazás": 2-10 opció). */
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 10;
/** Clock skew and the time between picking a deadline and sending it. */
const DEADLINE_GRACE_MS = 60_000;

export type PollLimits = Pick<
	SocialConfig['limits'],
	'pollOptionMaxLength' | 'pollMinDurationSeconds' | 'pollMaxDurationSeconds'
>;

/** What the client sends when creating or editing a poll. */
export interface PollInput {
	readonly options: ReadonlyArray<string>;
	readonly multipleChoice: boolean;
	readonly showVoters: boolean;
	/** ISO time, or null for no deadline. */
	readonly endsAt: string | null;
}

export interface NormalizedPoll {
	readonly labels: ReadonlyArray<string>;
	readonly multipleChoice: boolean;
	readonly showVoters: boolean;
	readonly endsAt: Date | null;
}

/** One entry of `post_revisions.poll_snapshot`. */
export interface PollSnapshotItem {
	readonly id: string;
	readonly label: string;
}

export interface PollOptionJson {
	readonly id: string;
	readonly label: string;
	/** Null while the viewer may not see the results. */
	readonly vote_count: number | null;
}

export interface PollJson {
	readonly id: string;
	readonly multiple_choice: boolean;
	readonly show_voters: boolean;
	/** The deadline the author set (null: none). */
	readonly ends_at: string | null;
	/** When the poll actually closed: closed early by the author, or the deadline passed. */
	readonly closed_at: string | null;
	readonly closed: boolean;
	/** Results show to the author, to those who voted, and to everyone once the poll is closed. */
	readonly results_visible: boolean;
	/** Distinct voters; null while the results are hidden. */
	readonly voter_count: number | null;
	readonly options: ReadonlyArray<PollOptionJson>;
	readonly my_option_ids: ReadonlyArray<string>;
	readonly can_vote: boolean;
	/** The author may close the poll now. */
	readonly can_close: boolean;
	/** The author may still change the options (no votes yet, still open). */
	readonly can_edit: boolean;
}

interface PollRow {
	readonly id: string;
	readonly multiple_choice: boolean;
	readonly show_voters: boolean;
	readonly ends_at: Date | null;
	readonly closed_at: Date | null;
}

const POLL_COLUMNS = 'id::text AS id, multiple_choice, show_voters, ends_at, closed_at';

export interface PollOwner {
	readonly postId: string;
	readonly pollId: string;
	readonly authorUserId: string;
}

export class PollService {
	public constructor(
		private readonly ids: SnowflakeGenerator,
		private readonly limits: PollLimits,
		private readonly now: () => number = Date.now,
	) {}

	/** Validates a poll from the client. Throws VALIDATION_FAILED with the offending field. */
	public normalize(input: PollInput): NormalizedPoll {
		const labels = input.options.map((label) => label.trim());
		if (labels.length < POLL_MIN_OPTIONS || labels.length > POLL_MAX_OPTIONS) {
			throw Errors.validation(`A poll needs ${POLL_MIN_OPTIONS} to ${POLL_MAX_OPTIONS} options`, {
				field: 'poll.options',
				min_items: POLL_MIN_OPTIONS,
				max_items: POLL_MAX_OPTIONS,
			});
		}
		const seen = new Set<string>();
		labels.forEach((label, index) => {
			if (label.length === 0) {
				throw Errors.validation('A poll option cannot be empty', {field: `poll.options.${index}`});
			}
			if (textLength(label) > this.limits.pollOptionMaxLength) {
				throw Errors.validation(`A poll option may be at most ${this.limits.pollOptionMaxLength} characters long`, {
					field: `poll.options.${index}`,
					max_length: this.limits.pollOptionMaxLength,
				});
			}
			const key = label.toLocaleLowerCase();
			if (seen.has(key)) {
				throw Errors.validation('The poll options must differ', {field: `poll.options.${index}`});
			}
			seen.add(key);
		});
		return {
			labels,
			multipleChoice: input.multipleChoice,
			showVoters: input.showVoters,
			endsAt: input.endsAt === null ? null : this.deadline(input.endsAt),
		};
	}

	public isClosed(row: PollRow): boolean {
		return row.closed_at !== null || (row.ends_at !== null && row.ends_at.getTime() <= this.now());
	}

	public async insert(db: Queryable, poll: NormalizedPoll): Promise<string> {
		const pollId = this.ids.next();
		await db.query('INSERT INTO polls (id, multiple_choice, show_voters, ends_at) VALUES ($1, $2, $3, $4)', [
			pollId,
			poll.multipleChoice,
			poll.showVoters,
			poll.endsAt,
		]);
		await this.insertOptions(db, pollId, poll.labels);
		return pollId;
	}

	/** Locks the poll row for the rest of the transaction. */
	public async lock(db: Queryable, pollId: string): Promise<PollRow> {
		const [row] = await db.query<PollRow>(`SELECT ${POLL_COLUMNS} FROM polls WHERE id = $1 FOR UPDATE`, [pollId]);
		if (row === undefined) {
			throw Errors.postUnavailable();
		}
		return row;
	}

	/** Every vote, those of blocked users included: any vote freezes the options. */
	public async hasVotes(db: Queryable, pollId: string): Promise<boolean> {
		const rows = await db.query('SELECT 1 FROM poll_votes WHERE poll_id = $1 LIMIT 1', [pollId]);
		return rows.length > 0;
	}

	public async snapshot(db: Queryable, pollId: string): Promise<Array<PollSnapshotItem>> {
		return await db.query<PollSnapshotItem>(
			'SELECT id::text AS id, label FROM poll_options WHERE poll_id = $1 ORDER BY sort',
			[pollId],
		);
	}

	/**
	 * Replaces the settings and, when `replaceOptions`, the options. Only valid while the poll has
	 * no votes, so there is nothing that points at the old option ids.
	 */
	public async update(db: Queryable, pollId: string, poll: NormalizedPoll, replaceOptions: boolean): Promise<void> {
		await db.query('UPDATE polls SET multiple_choice = $2, show_voters = $3, ends_at = $4 WHERE id = $1', [
			pollId,
			poll.multipleChoice,
			poll.showVoters,
			poll.endsAt,
		]);
		if (replaceOptions) {
			await db.query('DELETE FROM poll_options WHERE poll_id = $1', [pollId]);
			await this.insertOptions(db, pollId, poll.labels);
		}
	}

	/** Replaces the viewer's vote. The caller has checked canView for the post. */
	public async vote(db: Queryable, viewer: Viewer, pollId: string, optionIds: ReadonlyArray<string>): Promise<void> {
		const poll = await this.lock(db, pollId);
		if (this.isClosed(poll)) {
			throw Errors.pollClosed();
		}
		const chosen = [...new Set(optionIds)];
		if (chosen.length === 0 || (!poll.multiple_choice && chosen.length > 1)) {
			throw Errors.validation(poll.multiple_choice ? 'Choose at least one option' : 'Choose exactly one option', {
				field: 'option_ids',
			});
		}
		const known = new Set((await this.snapshot(db, pollId)).map((option) => option.id));
		if (chosen.some((id) => !known.has(id))) {
			throw Errors.validation('Unknown option for this poll', {field: 'option_ids'});
		}
		await db.query('DELETE FROM poll_votes WHERE poll_id = $1 AND user_id = $2', [pollId, viewer.userId]);
		await db.query(
			`INSERT INTO poll_votes (poll_id, option_id, user_id)
			 SELECT $1, option_id, $3 FROM unnest($2::bigint[]) AS option_id`,
			[pollId, chosen, viewer.userId],
		);
	}

	public async unvote(db: Queryable, viewer: Viewer, pollId: string): Promise<void> {
		const poll = await this.lock(db, pollId);
		if (this.isClosed(poll)) {
			throw Errors.pollClosed();
		}
		await db.query('DELETE FROM poll_votes WHERE poll_id = $1 AND user_id = $2', [pollId, viewer.userId]);
	}

	/** Closes the poll now. The caller has checked that the viewer is the author. Closing twice is a no-op. */
	public async close(db: Queryable, pollId: string): Promise<void> {
		const poll = await this.lock(db, pollId);
		if (this.isClosed(poll)) {
			return;
		}
		await db.query('UPDATE polls SET closed_at = $2 WHERE id = $1', [pollId, new Date(this.now())]);
	}

	/** Who chose an option, newest first, without users blocked in either direction. */
	public async voters(
		db: Queryable,
		viewer: Viewer,
		owner: PollOwner,
		optionId: string,
		page: {limit: number; offset: number},
	): Promise<{users: Array<{user_id: string; voted_at: string}>; next_offset: number | null}> {
		const [poll] = await db.query<PollRow>(`SELECT ${POLL_COLUMNS} FROM polls WHERE id = $1`, [owner.pollId]);
		if (poll === undefined) {
			throw Errors.postUnavailable();
		}
		if (!poll.show_voters) {
			throw Errors.pollVotersHidden();
		}
		if (owner.authorUserId !== viewer.userId && !this.isClosed(poll)) {
			const mine = await db.query('SELECT 1 FROM poll_votes WHERE poll_id = $1 AND user_id = $2 LIMIT 1', [
				owner.pollId,
				viewer.userId,
			]);
			if (mine.length === 0) {
				throw Errors.pollResultsHidden();
			}
		}
		const option = await db.query('SELECT 1 FROM poll_options WHERE id = $1 AND poll_id = $2', [
			optionId,
			owner.pollId,
		]);
		if (option.length === 0) {
			throw Errors.validation('Unknown option for this poll', {field: 'option_id'});
		}
		const rows = await db.query<{user_id: string; created_at: Date}>(
			`SELECT user_id::text AS user_id, created_at FROM poll_votes
			 WHERE option_id = $1 AND NOT (user_id = ANY($2::bigint[]))
			 ORDER BY created_at DESC, user_id DESC
			 LIMIT $3 OFFSET $4`,
			[optionId, [...viewer.blockedEitherWay], page.limit + 1, page.offset],
		);
		const hasMore = rows.length > page.limit;
		return {
			users: rows.slice(0, page.limit).map((row) => ({user_id: row.user_id, voted_at: row.created_at.toISOString()})),
			next_offset: hasMore ? page.offset + page.limit : null,
		};
	}

	/** The polls of posts that already passed canView, as this viewer sees them. Keyed by post id. */
	public async hydrate(
		db: Queryable,
		viewer: Viewer,
		owners: ReadonlyArray<PollOwner>,
	): Promise<Map<string, PollJson>> {
		const result = new Map<string, PollJson>();
		if (owners.length === 0) {
			return result;
		}
		const pollIds = owners.map((owner) => owner.pollId);
		const blocked = [...viewer.blockedEitherWay];
		const [polls, options, counts, voters, totals, mine] = await Promise.all([
			db.query<PollRow>(`SELECT ${POLL_COLUMNS} FROM polls WHERE id = ANY($1::bigint[])`, [pollIds]),
			db.query<{id: string; poll_id: string; label: string}>(
				`SELECT id::text AS id, poll_id::text AS poll_id, label FROM poll_options
				 WHERE poll_id = ANY($1::bigint[]) ORDER BY poll_id, sort`,
				[pollIds],
			),
			db.query<{option_id: string; n: number}>(
				`SELECT option_id::text AS option_id, count(*)::int AS n FROM poll_votes
				 WHERE poll_id = ANY($1::bigint[]) AND NOT (user_id = ANY($2::bigint[])) GROUP BY option_id`,
				[pollIds, blocked],
			),
			db.query<{poll_id: string; n: number}>(
				`SELECT poll_id::text AS poll_id, count(DISTINCT user_id)::int AS n FROM poll_votes
				 WHERE poll_id = ANY($1::bigint[]) AND NOT (user_id = ANY($2::bigint[])) GROUP BY poll_id`,
				[pollIds, blocked],
			),
			db.query<{poll_id: string}>(
				'SELECT DISTINCT poll_id::text AS poll_id FROM poll_votes WHERE poll_id = ANY($1::bigint[])',
				[pollIds],
			),
			db.query<{poll_id: string; option_id: string}>(
				`SELECT poll_id::text AS poll_id, option_id::text AS option_id FROM poll_votes
				 WHERE poll_id = ANY($1::bigint[]) AND user_id = $2`,
				[pollIds, viewer.userId],
			),
		]);
		const pollById = new Map(polls.map((poll) => [poll.id, poll]));
		const optionsByPoll = new Map<string, Array<{id: string; label: string}>>();
		for (const option of options) {
			const list = optionsByPoll.get(option.poll_id) ?? [];
			list.push({id: option.id, label: option.label});
			optionsByPoll.set(option.poll_id, list);
		}
		const countByOption = new Map(counts.map((row) => [row.option_id, row.n]));
		const votersByPoll = new Map(voters.map((row) => [row.poll_id, row.n]));
		const withVotes = new Set(totals.map((row) => row.poll_id));
		const mineByPoll = new Map<string, Array<string>>();
		for (const row of mine) {
			const list = mineByPoll.get(row.poll_id) ?? [];
			list.push(row.option_id);
			mineByPoll.set(row.poll_id, list);
		}

		for (const owner of owners) {
			const poll = pollById.get(owner.pollId);
			if (poll === undefined) {
				continue;
			}
			const closed = this.isClosed(poll);
			const isAuthor = owner.authorUserId === viewer.userId;
			const myOptionIds = mineByPoll.get(poll.id) ?? [];
			const resultsVisible = closed || isAuthor || myOptionIds.length > 0;
			const pollOptions = optionsByPoll.get(poll.id) ?? [];
			result.set(owner.postId, {
				id: poll.id,
				multiple_choice: poll.multiple_choice,
				show_voters: poll.show_voters,
				ends_at: poll.ends_at?.toISOString() ?? null,
				closed_at: (poll.closed_at ?? (closed ? poll.ends_at : null))?.toISOString() ?? null,
				closed,
				results_visible: resultsVisible,
				voter_count: resultsVisible ? (votersByPoll.get(poll.id) ?? 0) : null,
				options: pollOptions.map((option) => ({
					id: option.id,
					label: option.label,
					vote_count: resultsVisible ? (countByOption.get(option.id) ?? 0) : null,
				})),
				my_option_ids: pollOptions.filter((option) => myOptionIds.includes(option.id)).map((option) => option.id),
				can_vote: !closed,
				can_close: isAuthor && !closed,
				can_edit: isAuthor && !closed && !withVotes.has(poll.id),
			});
		}
		return result;
	}

	private deadline(value: string): Date {
		const endsAt = new Date(value);
		const now = this.now();
		const min = now + this.limits.pollMinDurationSeconds * 1000 - DEADLINE_GRACE_MS;
		const max = now + this.limits.pollMaxDurationSeconds * 1000 + DEADLINE_GRACE_MS;
		if (Number.isNaN(endsAt.getTime()) || endsAt.getTime() < min || endsAt.getTime() > max) {
			throw Errors.validation('The poll deadline is out of range', {
				field: 'poll.ends_at',
				min_duration_seconds: this.limits.pollMinDurationSeconds,
				max_duration_seconds: this.limits.pollMaxDurationSeconds,
			});
		}
		return endsAt;
	}

	private async insertOptions(db: Queryable, pollId: string, labels: ReadonlyArray<string>): Promise<void> {
		const optionIds = labels.map(() => this.ids.next());
		await db.query(
			`INSERT INTO poll_options (id, poll_id, label, sort)
			 SELECT option_id, $1, label, ordinality - 1
			 FROM unnest($2::bigint[], $3::text[]) WITH ORDINALITY AS t (option_id, label, ordinality)`,
			[pollId, optionIds, labels],
		);
	}
}
