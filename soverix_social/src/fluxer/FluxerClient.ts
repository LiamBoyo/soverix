// SPDX-License-Identifier: AGPL-3.0-or-later

import {z} from 'zod';
import {Errors} from '../Errors.ts';
import {isSnowflake} from '../Snowflake.ts';

export const RelationshipType = {
	FRIEND: 1,
	BLOCKED: 2,
	INCOMING_REQUEST: 3,
	OUTGOING_REQUEST: 4,
} as const;

const CurrentUserSchema = z.object({
	id: z.string(),
	bot: z.boolean().optional(),
	system: z.boolean().optional(),
});

const RelationshipListSchema = z.array(
	z.object({
		// For Fluxer relationships `id` is the other user's id.
		id: z.string(),
		type: z.number().int(),
	}),
);

export interface FluxerCurrentUser {
	readonly id: string;
	readonly bot: boolean;
	readonly system: boolean;
}

export interface FluxerRelationships {
	readonly friendIds: ReadonlyArray<string>;
	readonly blockedIds: ReadonlyArray<string>;
}

/** The subset of the Fluxer API that Social depends on. */
export interface FluxerApi {
	/** Returns null when Fluxer rejects the token. */
	getCurrentUser(authorization: string): Promise<FluxerCurrentUser | null>;
	getRelationships(authorization: string): Promise<FluxerRelationships | null>;
}

export class HttpFluxerApi implements FluxerApi {
	public constructor(
		private readonly baseUrl: string,
		private readonly timeoutMs: number,
		private readonly fetchImpl: typeof fetch = fetch,
	) {}

	public async getCurrentUser(authorization: string): Promise<FluxerCurrentUser | null> {
		const body = await this.get('/v1/users/@me', authorization);
		if (body === null) {
			return null;
		}
		const parsed = CurrentUserSchema.safeParse(body);
		if (!parsed.success || !isSnowflake(parsed.data.id)) {
			throw Errors.upstream('The Soverix API returned an unexpected user object');
		}
		const user = parsed.data;
		return {id: user.id, bot: user.bot === true, system: user.system === true};
	}

	public async getRelationships(authorization: string): Promise<FluxerRelationships | null> {
		const body = await this.get('/v1/users/@me/relationships', authorization);
		if (body === null) {
			return null;
		}
		const parsed = RelationshipListSchema.safeParse(body);
		if (!parsed.success) {
			throw Errors.upstream('The Soverix API returned an unexpected relationship list');
		}
		const relationships = parsed.data.filter((r) => isSnowflake(r.id));
		return {
			friendIds: relationships.filter((r) => r.type === RelationshipType.FRIEND).map((r) => r.id),
			blockedIds: relationships.filter((r) => r.type === RelationshipType.BLOCKED).map((r) => r.id),
		};
	}

	private async get(path: string, authorization: string): Promise<unknown | null> {
		let response: Response;
		try {
			response = await this.fetchImpl(`${this.baseUrl}${path}`, {
				headers: {Authorization: authorization, Accept: 'application/json'},
				signal: AbortSignal.timeout(this.timeoutMs),
			});
		} catch {
			throw Errors.upstream('The Soverix API did not respond');
		}
		if (response.status === 401 || response.status === 403) {
			return null;
		}
		if (!response.ok) {
			throw Errors.upstream(`The Soverix API answered ${response.status}`);
		}
		try {
			return await response.json();
		} catch {
			throw Errors.upstream('The Soverix API returned invalid JSON');
		}
	}
}
