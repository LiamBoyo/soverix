// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Viewer} from '../auth/AuthService.ts';
import type {CommentService} from '../comments/CommentService.ts';
import type {Database, Queryable} from '../db/Database.ts';
import {Errors, type SocialError} from '../Errors.ts';
import type {MediaSigner} from '../media/MediaSigner.ts';
import {mediaJson} from '../posts/PostHydrator.ts';
import type {PostService} from '../posts/PostService.ts';
import type {MediaJson} from '../posts/PostTypes.ts';
import type {RateLimiter} from '../RateLimiter.ts';
import type {SnowflakeGenerator} from '../Snowflake.ts';
import {textLength} from '../Text.ts';
import {isBlockedEitherWay} from '../visibility/CanView.ts';
import type {PermissionService, UserPermissionsJson} from './PermissionService.ts';
import type {SettingJson, SettingsService} from './SettingsService.ts';

export type ReportReason = 'nsfw' | 'spam' | 'harassment' | 'other';
export type ReportStatus = 'open' | 'resolved' | 'dismissed';
export type TargetType = 'post' | 'comment';
export type BanDuration = '1d' | '7d' | '30d' | 'permanent';

export const REPORT_NOTE_MAX_LENGTH = 500;
export const MOD_REASON_MAX_LENGTH = 500;
const DAY_MS = 86_400_000;
const BAN_DAYS: Record<Exclude<BanDuration, 'permanent'>, number> = {'1d': 1, '7d': 7, '30d': 30};

export interface ReportJson {
	readonly id: string;
	readonly target_type: TargetType;
	readonly target_id: string;
	readonly post_id: string;
	readonly target_author_id: string;
	readonly reporter_id: string;
	readonly reason: ReportReason;
	readonly note: string | null;
	readonly status: ReportStatus;
	readonly handled_by: string | null;
	readonly handled_at: string | null;
	readonly resolution: string | null;
	readonly created_at: string;
	/** What was reported, as it is now (moderators see it whatever its visibility). */
	readonly target: {
		readonly body: string | null;
		readonly media: ReadonlyArray<MediaJson>;
		readonly deleted: boolean;
		readonly created_at: string | null;
	};
	/** Open reports about the same content, this one included. */
	readonly open_reports: number;
}

export interface ModActionJson {
	readonly id: string;
	readonly actor_user_id: string;
	readonly action: string;
	readonly target_type: string;
	readonly target_id: string | null;
	readonly reason: string | null;
	readonly details: Record<string, unknown> | null;
	readonly created_at: string;
}

interface ReportRow {
	readonly id: string;
	readonly target_type: TargetType;
	readonly target_id: string;
	readonly post_id: string;
	readonly target_author_id: string;
	readonly reporter_id: string;
	readonly reason: ReportReason;
	readonly note: string | null;
	readonly status: ReportStatus;
	readonly handled_by: string | null;
	readonly handled_at: Date | null;
	readonly resolution: string | null;
	readonly created_at: Date;
}

const REPORT_COLUMNS = `id::text AS id, target_type, target_id::text AS target_id, post_id::text AS post_id,
	target_author_id::text AS target_author_id, reporter_id::text AS reporter_id, reason, note, status,
	handled_by::text AS handled_by, handled_at, resolution, created_at`;

function cleanText(value: string | null | undefined, field: string, max: number): string | null {
	const text = value?.trim() ?? '';
	if (textLength(text) > max) {
		throw Errors.validation(`${field} may be at most ${max} characters long`, {field, max_length: max});
	}
	return text.length > 0 ? text : null;
}

/** Reports, the admin page and moderator actions; everything an admin changes is logged in mod_actions. */
export class ModerationService {
	public constructor(
		private readonly db: Database,
		private readonly ids: SnowflakeGenerator,
		private readonly posts: PostService,
		private readonly comments: CommentService,
		private readonly permissions: PermissionService,
		private readonly settings: SettingsService,
		private readonly signer: MediaSigner,
		private readonly rateLimiter: RateLimiter,
		private readonly now: () => number = Date.now,
	) {}

	public assertAdmin(viewer: Viewer): void {
		if (!viewer.isAdmin) {
			throw Errors.notModerator();
		}
	}

	/**
	 * Files a report about content the viewer can see. Reporting the same thing again while the first
	 * report is open returns that report.
	 */
	public async report(
		viewer: Viewer,
		input: {targetType: TargetType; targetId: string; reason: ReportReason; note: string | null},
	): Promise<{id: string; status: ReportStatus; created_at: string}> {
		const note = cleanText(input.note, 'note', REPORT_NOTE_MAX_LENGTH);
		if (input.reason === 'other' && note === null) {
			throw Errors.validation('Describe the problem when the reason is "other"', {field: 'note'});
		}
		this.rateLimiter.consume('report', viewer.userId);
		return await this.db.transaction(async (tx) => {
			let postId: string;
			let authorId: string;
			if (input.targetType === 'post') {
				const post = await this.posts.loadViewable(tx, viewer, input.targetId);
				postId = post.id;
				authorId = post.author_user_id;
			} else {
				const [comment] = await tx.query<{post_id: string; author_user_id: string; deleted_at: Date | null}>(
					`SELECT post_id::text AS post_id, author_user_id::text AS author_user_id, deleted_at
					 FROM comments WHERE id = $1`,
					[input.targetId],
				);
				if (
					comment === undefined ||
					comment.deleted_at !== null ||
					isBlockedEitherWay(viewer, comment.author_user_id)
				) {
					throw Errors.commentNotFound();
				}
				await this.posts.loadViewable(tx, viewer, comment.post_id).catch(() => {
					throw Errors.commentNotFound();
				});
				postId = comment.post_id;
				authorId = comment.author_user_id;
			}
			if (authorId === viewer.userId) {
				throw Errors.cannotReportOwn();
			}
			await tx.query(
				`INSERT INTO reports (id, target_type, target_id, post_id, target_author_id, reporter_id, reason, note)
				 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
				 ON CONFLICT (target_type, target_id, reporter_id) WHERE status = 'open' DO NOTHING`,
				[this.ids.next(), input.targetType, input.targetId, postId, authorId, viewer.userId, input.reason, note],
			);
			const [row] = await tx.query<{id: string; status: ReportStatus; created_at: Date}>(
				`SELECT id::text AS id, status, created_at FROM reports
				 WHERE target_type = $1 AND target_id = $2 AND reporter_id = $3 AND status = 'open'`,
				[input.targetType, input.targetId, viewer.userId],
			);
			return {id: row.id, status: row.status, created_at: row.created_at.toISOString()};
		});
	}

	public async listReports(
		viewer: Viewer,
		query: {status: ReportStatus; before: string | null; limit: number},
	): Promise<{reports: Array<ReportJson>; next_before: string | null}> {
		this.assertAdmin(viewer);
		const rows = await this.db.query<ReportRow>(
			`SELECT ${REPORT_COLUMNS} FROM reports
			 WHERE status = $1 AND ($2::bigint IS NULL OR id < $2::bigint)
			 ORDER BY id DESC LIMIT $3`,
			[query.status, query.before, query.limit],
		);
		return {
			reports: await this.hydrateReports(this.db, rows),
			next_before: rows.length === query.limit ? rows[rows.length - 1].id : null,
		};
	}

	public async handleReport(
		viewer: Viewer,
		reportId: string,
		input: {status: Exclude<ReportStatus, 'open'>; resolution: string | null},
	): Promise<ReportJson> {
		this.assertAdmin(viewer);
		this.rateLimiter.consume('moderation', viewer.userId);
		const resolution = cleanText(input.resolution, 'resolution', MOD_REASON_MAX_LENGTH);
		return await this.db.transaction(async (tx) => {
			const [row] = await tx.query<ReportRow>(`SELECT ${REPORT_COLUMNS} FROM reports WHERE id = $1 FOR UPDATE`, [
				reportId,
			]);
			if (row === undefined) {
				throw Errors.reportNotFound();
			}
			if (row.status !== 'open') {
				throw Errors.reportHandled();
			}
			const [updated] = await tx.query<ReportRow>(
				`UPDATE reports SET status = $2, resolution = $3, handled_by = $4, handled_at = $5 WHERE id = $1
				 RETURNING ${REPORT_COLUMNS}`,
				[reportId, input.status, resolution, viewer.userId, new Date(this.now())],
			);
			await this.log(tx, viewer.userId, input.status === 'resolved' ? 'resolve_report' : 'dismiss_report', {
				targetType: 'report',
				targetId: reportId,
				reason: resolution,
				details: {target_type: row.target_type, target_id: row.target_id},
			});
			const [json] = await this.hydrateReports(tx, [updated]);
			return json;
		});
	}

	/** Deletes any post; open reports about it are resolved. */
	public async deletePost(viewer: Viewer, postId: string, reason: string | null): Promise<void> {
		this.assertAdmin(viewer);
		this.rateLimiter.consume('moderation', viewer.userId);
		const text = cleanText(reason, 'reason', MOD_REASON_MAX_LENGTH);
		await this.db.transaction(async (tx) => {
			const row = await this.posts.moderatorDelete(tx, viewer.userId, postId);
			if (row === null) {
				return;
			}
			await this.resolveReportsAbout(tx, viewer.userId, 'post', postId);
			await this.log(tx, viewer.userId, 'delete_post', {
				targetType: 'post',
				targetId: postId,
				reason: text,
				details: {author_id: row.author_user_id},
			});
		});
	}

	public async deleteComment(viewer: Viewer, commentId: string, reason: string | null): Promise<void> {
		this.assertAdmin(viewer);
		this.rateLimiter.consume('moderation', viewer.userId);
		const text = cleanText(reason, 'reason', MOD_REASON_MAX_LENGTH);
		await this.db.transaction(async (tx) => {
			const row = await this.comments.moderatorDelete(tx, viewer.userId, commentId);
			if (row === null) {
				return;
			}
			await this.resolveReportsAbout(tx, viewer.userId, 'comment', commentId);
			await this.log(tx, viewer.userId, 'delete_comment', {
				targetType: 'comment',
				targetId: commentId,
				reason: text,
				details: {author_id: row.author_user_id, post_id: row.post_id},
			});
		});
	}

	public async users(viewer: Viewer): Promise<Array<UserPermissionsJson>> {
		this.assertAdmin(viewer);
		return await this.permissions.list(200);
	}

	public async user(viewer: Viewer, userId: string): Promise<UserPermissionsJson> {
		this.assertAdmin(viewer);
		return await this.permissions.get(userId);
	}

	/**
	 * Grants or revokes Everyone posting, bans or lifts a ban. Each change is logged.
	 * - Owners (SOCIAL_ADMIN_USER_IDS) cannot be banned here.
	 * - Admins (known staff) are banned and unbanned by owners only; a banned admin is not an admin
	 *   for the ban's duration (AuthService), so cannot lift their own ban.
	 * - Revoking Everyone posting turns the user's public posts into friends posts unless
	 *   `demotePublicPosts` is false (staff and owners keep theirs).
	 * Refused bans are logged too (`ban_denied`).
	 */
	public async updateUser(
		viewer: Viewer,
		userId: string,
		input: {
			canPostPublic?: boolean;
			ban?: {duration: BanDuration; reason: string} | null;
			demotePublicPosts?: boolean;
		},
	): Promise<UserPermissionsJson> {
		this.assertAdmin(viewer);
		this.rateLimiter.consume('moderation', viewer.userId);
		let ban: {until: Date | null; reason: string} | null | undefined;
		if (input.ban === null) {
			ban = null;
		} else if (input.ban !== undefined) {
			if (userId === viewer.userId) {
				throw Errors.validation('You cannot ban yourself', {field: 'ban'});
			}
			const reason = cleanText(input.ban.reason, 'ban.reason', MOD_REASON_MAX_LENGTH);
			if (reason === null) {
				throw Errors.validation('A ban needs a reason; the user sees it', {field: 'ban.reason'});
			}
			const until =
				input.ban.duration === 'permanent' ? null : new Date(this.now() + BAN_DAYS[input.ban.duration] * DAY_MS);
			ban = {until, reason};
		}
		const actorRole = viewer.isOwner ? 'owner' : 'admin';
		const targetRole = await this.permissions.role(userId);
		if (ban !== undefined) {
			let refusal: SocialError | null = null;
			if (targetRole === 'owner' && ban !== null) {
				refusal = Errors.cannotBanOwner();
			} else if (targetRole === 'admin' && actorRole !== 'owner') {
				refusal = Errors.adminBanRequiresOwner();
			}
			if (refusal !== null) {
				await this.log(this.db, viewer.userId, 'ban_denied', {
					targetType: 'user',
					targetId: userId,
					reason: ban?.reason ?? null,
					details: {code: refusal.code, actor_role: actorRole, target_role: targetRole, lift: ban === null},
				});
				throw refusal;
			}
		}
		return await this.db.transaction(async (tx) => {
			const before = await this.permissions.get(userId, tx);
			const after = await this.permissions.set(tx, viewer.userId, userId, {canPostPublic: input.canPostPublic, ban});
			if (before.can_post_public !== after.can_post_public) {
				let demoted = 0;
				if (!after.can_post_public && input.demotePublicPosts !== false && targetRole === 'user') {
					const rows = await tx.query(
						`UPDATE posts SET visibility = 'friends'
						 WHERE author_user_id = $1 AND visibility = 'public' AND deleted_at IS NULL RETURNING id`,
						[userId],
					);
					demoted = rows.length;
				}
				await this.log(tx, viewer.userId, after.can_post_public ? 'grant_public' : 'revoke_public', {
					targetType: 'user',
					targetId: userId,
					details: after.can_post_public ? undefined : {demoted_posts: demoted},
				});
			}
			if (ban === null && before.posting_ban !== null) {
				await this.log(tx, viewer.userId, 'unban', {
					targetType: 'user',
					targetId: userId,
					details: {actor_role: actorRole, target_role: targetRole},
				});
			} else if (ban) {
				await this.log(tx, viewer.userId, 'ban', {
					targetType: 'user',
					targetId: userId,
					reason: ban.reason,
					details: {
						until: ban.until?.toISOString() ?? null,
						duration: input.ban?.duration,
						actor_role: actorRole,
						target_role: targetRole,
					},
				});
			}
			return after;
		});
	}

	public async listSettings(viewer: Viewer): Promise<Array<SettingJson>> {
		this.assertAdmin(viewer);
		return await this.settings.list();
	}

	public async updateSettings(
		viewer: Viewer,
		changes: Readonly<Record<string, number | null>>,
	): Promise<Array<SettingJson>> {
		this.assertAdmin(viewer);
		this.rateLimiter.consume('moderation', viewer.userId);
		const applied = await this.db.transaction(async (tx) => {
			const result = await this.settings.update(tx, viewer.userId, changes);
			if (Object.keys(result).length > 0) {
				await this.log(tx, viewer.userId, 'update_settings', {targetType: 'settings', details: result});
			}
			return result;
		});
		this.settings.apply(applied);
		return await this.settings.list();
	}

	/** Admins that appear in the log, for the log filter. */
	public async actors(viewer: Viewer): Promise<Array<string>> {
		this.assertAdmin(viewer);
		const rows = await this.db.query<{actor: string}>(
			'SELECT actor_user_id::text AS actor FROM mod_actions GROUP BY actor_user_id ORDER BY max(id) DESC LIMIT 200',
		);
		return rows.map((row) => row.actor);
	}

	public async actions(
		viewer: Viewer,
		page: {before: string | null; limit: number; actions?: ReadonlyArray<string>; actorId?: string | null},
	): Promise<{actions: Array<ModActionJson>; next_before: string | null}> {
		this.assertAdmin(viewer);
		const rows = await this.db.query<{
			id: string;
			actor_user_id: string;
			action: string;
			target_type: string;
			target_id: string | null;
			reason: string | null;
			details: Record<string, unknown> | null;
			created_at: Date;
		}>(
			`SELECT id::text AS id, actor_user_id::text AS actor_user_id, action, target_type, target_id::text AS target_id,
			        reason, details, created_at
			 FROM mod_actions
			 WHERE ($1::bigint IS NULL OR id < $1::bigint)
			   AND (cardinality($3::text[]) = 0 OR action = ANY($3::text[]))
			   AND ($4::bigint IS NULL OR actor_user_id = $4::bigint)
			 ORDER BY id DESC LIMIT $2`,
			[page.before, page.limit, [...(page.actions ?? [])], page.actorId ?? null],
		);
		return {
			actions: rows.map((row) => ({...row, created_at: row.created_at.toISOString()})),
			next_before: rows.length === page.limit ? rows[rows.length - 1].id : null,
		};
	}

	private async resolveReportsAbout(db: Queryable, actorUserId: string, type: TargetType, id: string): Promise<void> {
		await db.query(
			`UPDATE reports SET status = 'resolved', resolution = COALESCE(resolution, 'content_deleted'),
			   handled_by = $3, handled_at = $4
			 WHERE target_type = $1 AND target_id = $2 AND status = 'open'`,
			[type, id, actorUserId, new Date(this.now())],
		);
	}

	private async log(
		db: Queryable,
		actorUserId: string,
		action: string,
		entry: {targetType: string; targetId?: string; reason?: string | null; details?: Record<string, unknown>},
	): Promise<void> {
		await db.query(
			`INSERT INTO mod_actions (id, actor_user_id, action, target_type, target_id, reason, details)
			 VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
			[
				this.ids.next(),
				actorUserId,
				action,
				entry.targetType,
				entry.targetId ?? null,
				entry.reason ?? null,
				entry.details === undefined ? null : JSON.stringify(entry.details),
			],
		);
	}

	private async hydrateReports(db: Queryable, rows: ReadonlyArray<ReportRow>): Promise<Array<ReportJson>> {
		if (rows.length === 0) {
			return [];
		}
		const postIds = [...new Set(rows.filter((row) => row.target_type === 'post').map((row) => row.target_id))];
		const commentIds = [...new Set(rows.filter((row) => row.target_type === 'comment').map((row) => row.target_id))];
		const [posts, media, comments, counts] = await Promise.all([
			db.query<{id: string; body: string; deleted_at: Date | null; created_at: Date}>(
				'SELECT id::text AS id, body, deleted_at, created_at FROM posts WHERE id = ANY($1::bigint[])',
				[postIds],
			),
			db.query<{id: string; post_id: string; type: 'image' | 'gif'; mime: string; width: number; height: number}>(
				`SELECT id::text AS id, post_id::text AS post_id, type, mime, width, height FROM post_media
				 WHERE post_id = ANY($1::bigint[]) AND deleted_at IS NULL AND detached_at IS NULL ORDER BY post_id, sort`,
				[postIds],
			),
			db.query<{id: string; body: string; deleted_at: Date | null; created_at: Date}>(
				'SELECT id::text AS id, body, deleted_at, created_at FROM comments WHERE id = ANY($1::bigint[])',
				[commentIds],
			),
			db.query<{target_type: TargetType; target_id: string; n: number}>(
				`SELECT target_type, target_id::text AS target_id, count(*)::int AS n FROM reports
				 WHERE status = 'open' AND target_id = ANY($1::bigint[]) GROUP BY target_type, target_id`,
				[[...postIds, ...commentIds]],
			),
		]);
		const postById = new Map(posts.map((row) => [row.id, row]));
		const commentById = new Map(comments.map((row) => [row.id, row]));
		const countByTarget = new Map(counts.map((row) => [`${row.target_type}:${row.target_id}`, row.n]));
		return rows.map((row) => {
			const content = row.target_type === 'post' ? postById.get(row.target_id) : commentById.get(row.target_id);
			const deleted = content === undefined || content.deleted_at !== null;
			return {
				id: row.id,
				target_type: row.target_type,
				target_id: row.target_id,
				post_id: row.post_id,
				target_author_id: row.target_author_id,
				reporter_id: row.reporter_id,
				reason: row.reason,
				note: row.note,
				status: row.status,
				handled_by: row.handled_by,
				handled_at: row.handled_at?.toISOString() ?? null,
				resolution: row.resolution,
				created_at: row.created_at.toISOString(),
				target: {
					body: content?.body ?? null,
					media:
						row.target_type === 'post' && !deleted
							? media.filter((item) => item.post_id === row.target_id).map((item) => mediaJson(this.signer, item))
							: [],
					deleted,
					created_at: content?.created_at.toISOString() ?? null,
				},
				open_reports: countByTarget.get(`${row.target_type}:${row.target_id}`) ?? 0,
			};
		});
	}
}
