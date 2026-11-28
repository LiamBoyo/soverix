// SPDX-License-Identifier: AGPL-3.0-or-later

import {createHash} from 'node:crypto';
import type {Database} from '../db/Database.ts';
import {Errors} from '../Errors.ts';
import type {FluxerApi, FluxerRelationships} from '../fluxer/FluxerClient.ts';
import {TtlCache} from './TtlCache.ts';

/** Everything visibility decisions need to know about the person making a request. */
export interface Viewer {
	readonly userId: string;
	readonly friendIds: ReadonlySet<string>;
	/** Users blocked in either direction, as far as the block snapshots know. */
	readonly blockedEitherWay: ReadonlySet<string>;
}

const MAX_TOKEN_LENGTH = 4096;
const CACHE_MAX_ENTRIES = 50_000;

function tokenCacheKey(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

interface CachedRelationships {
	readonly relationships: FluxerRelationships;
}

export class AuthService {
	private readonly userByToken: TtlCache<string>;
	private readonly relationshipsByUser: TtlCache<CachedRelationships>;
	private readonly betaUserIds: ReadonlySet<string> | null;

	public constructor(
		private readonly db: Database,
		private readonly fluxer: FluxerApi,
		options: {
			authTtlMs: number;
			relationshipTtlMs: number;
			/** Closed beta allow-list; `null` lets every (non-bot) user in. */
			betaUserIds?: ReadonlySet<string> | null;
			now?: () => number;
		},
	) {
		this.betaUserIds = options.betaUserIds ?? null;
		this.userByToken = new TtlCache(options.authTtlMs, CACHE_MAX_ENTRIES, options.now);
		this.relationshipsByUser = new TtlCache(options.relationshipTtlMs, CACHE_MAX_ENTRIES, options.now);
	}

	/**
	 * Resolves the Authorization header to a viewer. The header is forwarded to Fluxer unchanged,
	 * so it works with the session token the web and desktop clients already send.
	 */
	public async authenticate(authorization: string | undefined): Promise<Viewer> {
		const token = authorization?.trim() ?? '';
		const userId = await this.resolveUserId(token);
		if (userId === null) {
			throw Errors.unauthorized();
		}
		// Checked before relationships are fetched, so users outside the beta leave no block snapshot behind.
		if (!this.isAllowed(userId)) {
			throw Errors.notInBeta();
		}
		const tokenKey = tokenCacheKey(token);

		let cached = this.relationshipsByUser.get(userId);
		if (cached === undefined) {
			const relationships = await this.fluxer.getRelationships(token);
			if (relationships === null) {
				this.userByToken.delete(tokenKey);
				throw Errors.unauthorized();
			}
			await this.syncBlockSnapshot(userId, relationships.blockedIds);
			cached = {relationships};
			this.relationshipsByUser.set(userId, cached);
		}

		const blockedEitherWay = await this.loadBlockedEitherWay(userId);
		return {userId, friendIds: new Set(cached.relationships.friendIds), blockedEitherWay};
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
	 * invalid token; bot and system accounts are rejected.
	 */
	public async resolveUserId(authorization: string | undefined): Promise<string | null> {
		const token = authorization?.trim() ?? '';
		if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
			return null;
		}
		const tokenKey = tokenCacheKey(token);
		const cached = this.userByToken.get(tokenKey);
		if (cached !== undefined) {
			return cached;
		}
		const user = await this.fluxer.getCurrentUser(token);
		if (user === null) {
			return null;
		}
		if (user.bot || user.system) {
			throw Errors.botsNotAllowed();
		}
		this.userByToken.set(tokenKey, user.id);
		return user.id;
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
