// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Viewer} from '../auth/AuthService.ts';
import type {Queryable} from '../db/Database.ts';
import {Errors} from '../Errors.ts';
import type {FeedScope} from '../posts/PostService.ts';

export interface PostingBanJson {
	/** Null for a permanent ban. */
	readonly until: string | null;
	readonly reason: string;
	readonly since: string;
}

/** owner: SOCIAL_ADMIN_USER_IDS; admin: Fluxer staff as last seen by Social; user: everyone else. */
export type SocialRole = 'owner' | 'admin' | 'user';

export interface UserPermissionsJson {
	readonly user_id: string;
	readonly role: SocialRole;
	/** Granted by an admin; admins can post to Everyone regardless. */
	readonly can_post_public: boolean;
	/** Null while the user is not banned (an expired ban reads as null). */
	readonly posting_ban: PostingBanJson | null;
	readonly updated_by: string | null;
	readonly updated_at: string | null;
}

export interface MeJson {
	readonly user_id: string;
	readonly is_admin: boolean;
	readonly is_owner: boolean;
	readonly can_post_public: boolean;
	readonly posting_ban: PostingBanJson | null;
	readonly preferences: {readonly default_feed: FeedScope};
	/** Admins only: open reports, for the badge on the Moderation menu. */
	readonly open_reports?: number;
}

interface PermissionRow {
	readonly user_id: string;
	readonly can_post_public: boolean;
	readonly banned_at: Date | null;
	readonly banned_until: Date | null;
	readonly ban_reason: string | null;
	readonly updated_by: string;
	readonly updated_at: Date;
}

const COLUMNS =
	'user_id::text AS user_id, can_post_public, banned_at, banned_until, ban_reason, updated_by::text AS updated_by, updated_at';

/** Per-user rights set from the admin page (Everyone posting, posting bans) and user preferences. */
export class PermissionService {
	public constructor(
		private readonly db: Queryable,
		private readonly now: () => number = Date.now,
		/** SOCIAL_ADMIN_USER_IDS. */
		private readonly owners: ReadonlySet<string> = new Set(),
	) {}

	public isOwner(userId: string): boolean {
		return this.owners.has(userId);
	}

	public async role(userId: string, db: Queryable = this.db): Promise<SocialRole> {
		if (this.owners.has(userId)) return 'owner';
		const rows = await db.query('SELECT 1 FROM known_staff WHERE user_id = $1', [userId]);
		return rows.length > 0 ? 'admin' : 'user';
	}

	public async get(userId: string, db: Queryable = this.db): Promise<UserPermissionsJson> {
		const [row] = await db.query<PermissionRow>(`SELECT ${COLUMNS} FROM user_permissions WHERE user_id = $1`, [userId]);
		return this.toJson(userId, row, await this.role(userId, db));
	}

	/** Users with a grant or a ban on record, most recently changed first. */
	public async list(limit: number): Promise<Array<UserPermissionsJson>> {
		const rows = await this.db.query<PermissionRow>(
			`SELECT ${COLUMNS} FROM user_permissions
			 WHERE can_post_public OR banned_at IS NOT NULL
			 ORDER BY updated_at DESC, user_id DESC LIMIT $1`,
			[limit],
		);
		const staff = new Set(
			(
				await this.db.query<{user_id: string}>(
					'SELECT user_id::text AS user_id FROM known_staff WHERE user_id = ANY($1::bigint[])',
					[rows.map((row) => row.user_id)],
				)
			).map((row) => row.user_id),
		);
		const roleOf = (userId: string): SocialRole => {
			if (this.owners.has(userId)) return 'owner';
			return staff.has(userId) ? 'admin' : 'user';
		};
		// An expired ban without a grant is history, not a current right.
		return rows
			.map((row) => this.toJson(row.user_id, row, roleOf(row.user_id)))
			.filter((entry) => entry.can_post_public || entry.posting_ban !== null);
	}

	public async canPostPublic(viewer: Viewer): Promise<boolean> {
		return viewer.isAdmin || (await this.get(viewer.userId)).can_post_public;
	}

	/** Throws POSTING_BANNED for a banned user: no posts, comments or edits. Likes, votes and reports stay. */
	public async assertCanWrite(viewer: Viewer): Promise<void> {
		const ban = (await this.get(viewer.userId)).posting_ban;
		if (ban !== null) {
			throw Errors.postingBanned(ban.until, ban.reason);
		}
	}

	public async me(viewer: Viewer): Promise<MeJson> {
		const [permissions, preferences, openReports] = await Promise.all([
			this.get(viewer.userId),
			this.preferences(viewer.userId),
			viewer.isAdmin
				? this.db
						.query<{n: number}>("SELECT count(*)::int AS n FROM reports WHERE status = 'open'")
						.then((rows) => rows[0]?.n ?? 0)
				: Promise.resolve(undefined),
		]);
		return {
			...(openReports === undefined ? {} : {open_reports: openReports}),
			user_id: viewer.userId,
			is_admin: viewer.isAdmin,
			is_owner: viewer.isOwner,
			can_post_public: viewer.isAdmin || permissions.can_post_public,
			posting_ban: permissions.posting_ban,
			preferences,
		};
	}

	public async preferences(userId: string): Promise<{default_feed: FeedScope}> {
		const [row] = await this.db.query<{default_feed: FeedScope}>(
			'SELECT default_feed FROM user_preferences WHERE user_id = $1',
			[userId],
		);
		return {default_feed: row?.default_feed ?? 'everyone'};
	}

	public async setPreferences(userId: string, input: {default_feed: FeedScope}): Promise<{default_feed: FeedScope}> {
		await this.db.query(
			`INSERT INTO user_preferences (user_id, default_feed) VALUES ($1, $2)
			 ON CONFLICT (user_id) DO UPDATE SET default_feed = EXCLUDED.default_feed, updated_at = now()`,
			[userId, input.default_feed],
		);
		return {default_feed: input.default_feed};
	}

	/** Writes the rights of a user. `ban: null` lifts a ban, `undefined` leaves it alone. */
	public async set(
		db: Queryable,
		actorUserId: string,
		userId: string,
		change: {canPostPublic?: boolean; ban?: {until: Date | null; reason: string} | null},
	): Promise<UserPermissionsJson> {
		const current = await this.get(userId, db);
		const canPostPublic = change.canPostPublic ?? current.can_post_public;
		let bannedAt: Date | null = current.posting_ban ? new Date(current.posting_ban.since) : null;
		let bannedUntil: Date | null = current.posting_ban?.until ? new Date(current.posting_ban.until) : null;
		let reason: string | null = current.posting_ban?.reason ?? null;
		if (change.ban === null) {
			bannedAt = null;
			bannedUntil = null;
			reason = null;
		} else if (change.ban !== undefined) {
			bannedAt = new Date(this.now());
			bannedUntil = change.ban.until;
			reason = change.ban.reason;
		}
		const [row] = await db.query<PermissionRow>(
			`INSERT INTO user_permissions AS u (user_id, can_post_public, banned_at, banned_until, ban_reason, updated_by)
			 VALUES ($1, $2, $3, $4, $5, $6)
			 ON CONFLICT (user_id) DO UPDATE SET can_post_public = EXCLUDED.can_post_public,
			   banned_at = EXCLUDED.banned_at, banned_until = EXCLUDED.banned_until, ban_reason = EXCLUDED.ban_reason,
			   updated_by = EXCLUDED.updated_by, updated_at = now()
			 RETURNING ${COLUMNS}`,
			[userId, canPostPublic, bannedAt, bannedUntil, reason, actorUserId],
		);
		return this.toJson(userId, row, await this.role(userId, db));
	}

	private toJson(userId: string, row: PermissionRow | undefined, role: SocialRole): UserPermissionsJson {
		// Owners are never banned, whatever an older row says.
		const active =
			role !== 'owner' &&
			row?.banned_at != null &&
			(row.banned_until === null || row.banned_until.getTime() > this.now());
		return {
			user_id: userId,
			role,
			can_post_public: row?.can_post_public ?? false,
			posting_ban:
				active && row?.banned_at
					? {
							until: row.banned_until?.toISOString() ?? null,
							reason: row.ban_reason ?? '',
							since: row.banned_at.toISOString(),
						}
					: null,
			updated_by: row?.updated_by ?? null,
			updated_at: row?.updated_at.toISOString() ?? null,
		};
	}
}
