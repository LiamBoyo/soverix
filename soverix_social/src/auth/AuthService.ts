// SPDX-License-Identifier: AGPL-3.0-or-later

import {createHash} from 'node:crypto';
import type {Database} from '../db/Database.ts';
import {Errors} from '../Errors.ts';
import type {FluxerApi, FluxerCaller, FluxerRelationships} from '../fluxer/FluxerClient.ts';
import {clientIpKey, type RateLimiter} from '../RateLimiter.ts';
import {TtlCache} from './TtlCache.ts';

/** Everything visibility decisions need to know about the person making a request. */
export interface Viewer {
	readonly userId: string;
	readonly friendIds: ReadonlySet<string>;
	/** Users blocked in either direction, as far as the block snapshots know. */
	readonly blockedEitherWay: ReadonlySet<string>;
	/**
	 * Social admin: an owner, or Fluxer staff who is not banned from posting (a banned admin loses
	 * the admin rights for the ban's duration).
	 */
	readonly isAdmin: boolean;
	/** Listed in SOCIAL_ADMIN_USER_IDS: always admin, cannot be banned from the UI, bans and unbans admins. */
	readonly isOwner: boolean;
}

interface CachedUser {
	readonly id: string;
	readonly staff: boolean;
	/** When the Fluxer API last confirmed this (for the shorter admin recheck). */
	readonly fetchedAt: number;
}

export interface AuthenticateOptions {
	/** Refetch the user when the cached staff flag is older than this (the /v1/mod routes). */
	readonly maxUserAgeMs?: number;
}

const MAX_TOKEN_LENGTH = 4096;
const MAX_CLIENT_IP_HEADER_LENGTH = 512;
// biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/u;
const CACHE_MAX_ENTRIES = 50_000;

/**
 * Checked on every authenticated request, cached or not, so a request without the header behaves
 * the same whether or not the token happens to be cached.
 */
function caller(token: string, clientIpHeader: string | undefined): FluxerCaller {
	const clientIp = clientIpHeader?.trim() ?? '';
	if (clientIp.length === 0) {
		throw Errors.clientIpMissing();
	}
	if (clientIp.length > MAX_CLIENT_IP_HEADER_LENGTH || CONTROL_CHARACTERS.test(clientIp)) {
		throw Errors.validation('The client IP header is malformed', {field: 'client_ip'});
	}
	return {authorization: token, clientIp};
}

function tokenCacheKey(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

interface CachedRelationships {
	readonly relationships: FluxerRelationships;
}

/** Why a token is remembered as unusable: the API rejected it, or it belongs to a bot/system account. */
type NegativeReason = 'invalid' | 'bot';

export class AuthService {
	private readonly userByToken: TtlCache<CachedUser>;
	private readonly rejectedTokens: TtlCache<NegativeReason>;
	private readonly relationshipsByUser: TtlCache<CachedRelationships>;
	private readonly betaUserIds: ReadonlySet<string> | null;
	private readonly adminUserIds: ReadonlySet<string>;
	private readonly now: () => number;
	private readonly rateLimiter: RateLimiter | null;

	public constructor(
		private readonly db: Database,
		private readonly fluxer: FluxerApi,
		options: {
			authTtlMs: number;
			relationshipTtlMs: number;
			/** How long a rejected or bot token is answered from memory; 0 turns the negative cache off. */
			negativeAuthTtlMs?: number;
			/** Closed beta allow-list; `null` lets every (non-bot) user in. */
			betaUserIds?: ReadonlySet<string> | null;
			/** Social owners (SOCIAL_ADMIN_USER_IDS). */
			adminUserIds?: ReadonlySet<string>;
			/** Limits token lookups at the Soverix API per client IP (`auth_lookup`). */
			rateLimiter?: RateLimiter | null;
			now?: () => number;
		},
	) {
		this.betaUserIds = options.betaUserIds ?? null;
		this.adminUserIds = options.adminUserIds ?? new Set();
		this.now = options.now ?? Date.now;
		this.rateLimiter = options.rateLimiter ?? null;
		this.userByToken = new TtlCache(options.authTtlMs, CACHE_MAX_ENTRIES, options.now);
		this.rejectedTokens = new TtlCache(options.negativeAuthTtlMs ?? 0, CACHE_MAX_ENTRIES, options.now);
		this.relationshipsByUser = new TtlCache(options.relationshipTtlMs, CACHE_MAX_ENTRIES, options.now);
	}

	/**
	 * Resolves the Authorization header to a viewer. The header is forwarded to Fluxer unchanged,
	 * so it works with the session token the web and desktop clients already send.
	 */
	public async authenticate(
		authorization: string | undefined,
		clientIpHeader: string | undefined,
		options: AuthenticateOptions = {},
	): Promise<Viewer> {
		const token = authorization?.trim() ?? '';
		const user = await this.resolveUser(token, clientIpHeader, options.maxUserAgeMs);
		if (user === null) {
			throw Errors.unauthorized();
		}
		const userId = user.id;
		// Checked before relationships are fetched, so users outside the beta leave no block snapshot behind.
		if (!this.isAllowed(userId)) {
			throw Errors.notInBeta();
		}
		const tokenKey = tokenCacheKey(token);

		let cached = this.relationshipsByUser.get(userId);
		if (cached === undefined) {
			const relationships = await this.fluxer.getRelationships(caller(token, clientIpHeader));
			if (relationships === null) {
				// Revoked between the two calls: forget the user and remember the rejection.
				this.userByToken.delete(tokenKey);
				this.rejectedTokens.set(tokenKey, 'invalid');
				throw Errors.unauthorized();
			}
			await this.syncBlockSnapshot(userId, relationships.blockedIds);
			cached = {relationships};
			this.relationshipsByUser.set(userId, cached);
		}

		const blockedEitherWay = await this.loadBlockedEitherWay(userId);
		const isOwner = this.adminUserIds.has(userId);
		// Owners cannot be banned from the UI; for staff a posting ban also suspends the admin rights.
		const isAdmin = isOwner || (user.staff && !(await this.isPostingBanned(userId)));
		return {
			userId,
			friendIds: new Set(cached.relationships.friendIds),
			blockedEitherWay,
			isAdmin,
			isOwner,
		};
	}

	/** Whether Social is restricted to a beta allow-list. */
	public get restricted(): boolean {
		return this.betaUserIds !== null;
	}

	public isAllowed(userId: string): boolean {
		return this.betaUserIds === null || this.betaUserIds.has(userId);
	}

	/**
	 * Resolves a token to a user id without loading relationships. Returns `null` for a missing or
	 * invalid token; bot and system accounts are rejected. `clientIpHeader` is the client IP header
	 * the edge sent (SOCIAL_CLIENT_IP_HEADER); it is required with a token and forwarded to Fluxer.
	 *
	 * Only cache misses reach the Soverix API. Those are limited per client IP (`auth_lookup`), and
	 * rejected or bot tokens are remembered for SOCIAL_NEGATIVE_AUTH_CACHE_TTL_SECONDS, so replaying
	 * a bad token or spraying random ones costs the API at most the lookup limit per IP.
	 */
	public async resolveUserId(
		authorization: string | undefined,
		clientIpHeader: string | undefined,
	): Promise<string | null> {
		return (await this.resolveUser(authorization, clientIpHeader))?.id ?? null;
	}

	private async resolveUser(
		authorization: string | undefined,
		clientIpHeader: string | undefined,
		maxAgeMs?: number,
	): Promise<CachedUser | null> {
		const token = authorization?.trim() ?? '';
		if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
			return null;
		}
		const call = caller(token, clientIpHeader);
		const tokenKey = tokenCacheKey(token);
		const cached = this.userByToken.get(tokenKey);
		if (cached !== undefined && (maxAgeMs === undefined || this.now() - cached.fetchedAt <= maxAgeMs)) {
			return cached;
		}
		const rejected = this.rejectedTokens.get(tokenKey);
		if (rejected === 'invalid') {
			return null;
		}
		if (rejected === 'bot') {
			throw Errors.botsNotAllowed();
		}
		this.rateLimiter?.consume('auth_lookup', clientIpKey(call.clientIp));
		const user = await this.fluxer.getCurrentUser(call);
		if (user === null) {
			this.rejectedTokens.set(tokenKey, 'invalid');
			return null;
		}
		if (user.bot || user.system) {
			this.rejectedTokens.set(tokenKey, 'bot');
			throw Errors.botsNotAllowed();
		}
		const resolved = {id: user.id, staff: user.staff, fetchedAt: this.now()};
		this.userByToken.set(tokenKey, resolved);
		await this.recordStaff(user.id, user.staff);
		return resolved;
	}

	/** Remembers who is staff, so only owners may ban them (ModerationService). */
	private async recordStaff(userId: string, staff: boolean): Promise<void> {
		if (staff) {
			await this.db.query(
				'INSERT INTO known_staff (user_id) VALUES ($1) ON CONFLICT (user_id) DO UPDATE SET checked_at = now()',
				[userId],
			);
		} else {
			await this.db.query('DELETE FROM known_staff WHERE user_id = $1', [userId]);
		}
	}

	private async isPostingBanned(userId: string): Promise<boolean> {
		const rows = await this.db.query(
			`SELECT 1 FROM user_permissions
			 WHERE user_id = $1 AND banned_at IS NOT NULL AND (banned_until IS NULL OR banned_until > $2)`,
			[userId, new Date(this.now())],
		);
		return rows.length > 0;
	}

	private async syncBlockSnapshot(userId: string, blockedIds: ReadonlyArray<string>): Promise<void> {
		await this.db.transaction(async (tx) => {
			await tx.query(
				'DELETE FROM user_blocks WHERE blocker_user_id = $1 AND NOT (blocked_user_id = ANY($2::bigint[]))',
				[userId, blockedIds],
			);
			if (blockedIds.length > 0) {
				await tx.query(
					`INSERT INTO user_blocks (blocker_user_id, blocked_user_id)
					 SELECT $1, unnest($2::bigint[])
					 ON CONFLICT (blocker_user_id, blocked_user_id) DO UPDATE SET synced_at = now()`,
					[userId, blockedIds],
				);
			}
		});
	}

	private async loadBlockedEitherWay(userId: string): Promise<Set<string>> {
		const rows = await this.db.query<{other: string}>(
			`SELECT blocked_user_id::text AS other FROM user_blocks WHERE blocker_user_id = $1
			 UNION
			 SELECT blocker_user_id::text AS other FROM user_blocks WHERE blocked_user_id = $1`,
			[userId],
		);
		return new Set(rows.map((row) => row.other));
	}
}
