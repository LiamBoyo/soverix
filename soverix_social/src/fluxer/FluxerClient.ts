// SPDX-License-Identifier: AGPL-3.0-or-later

import {z} from 'zod';
import {Errors} from '../Errors.ts';
import {type Logger, silentLogger} from '../Logger.ts';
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
	// Only on the private (@me) user object.
	is_staff: z.boolean().optional(),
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
	/** Fluxer staff (`is_staff`); they are Social admins. */
	readonly staff: boolean;
}

export interface FluxerRelationships {
	readonly friendIds: ReadonlyArray<string>;
	readonly blockedIds: ReadonlyArray<string>;
}

/**
 * Who a Fluxer call is made for. `clientIp` is the client IP header value Social received from the
 * edge, passed on unchanged: the Fluxer API rejects requests it cannot attribute to a client IP
 * (RequireClientIpMiddleware), and this way it sees the same IP as for the user's own /api calls.
 */
export interface FluxerCaller {
	readonly authorization: string;
	readonly clientIp: string;
}

/** The subset of the Fluxer API that Social depends on. */
export interface FluxerApi {
	/** Returns null when Fluxer rejects the token. */
	getCurrentUser(caller: FluxerCaller): Promise<FluxerCurrentUser | null>;
	getRelationships(caller: FluxerCaller): Promise<FluxerRelationships | null>;
}

const ErrorBodySchema = z.object({code: z.string()}).partial();

export class HttpFluxerApi implements FluxerApi {
	public constructor(
		private readonly baseUrl: string,
		private readonly timeoutMs: number,
		/** Lower-case header name, the same as the API's FLUXER_CLIENT_IP_HEADER_NAME. */
		private readonly clientIpHeader: string = 'x-forwarded-for',
		private readonly fetchImpl: typeof fetch = fetch,
		private readonly logger: Logger = silentLogger,
	) {}

	public async getCurrentUser(caller: FluxerCaller): Promise<FluxerCurrentUser | null> {
		const body = await this.get('/v1/users/@me', caller);
		if (body === null) {
			return null;
		}
		const parsed = CurrentUserSchema.safeParse(body);
		if (!parsed.success || !isSnowflake(parsed.data.id)) {
			throw Errors.upstream('The Soverix API returned an unexpected user object');
		}
		const user = parsed.data;
		return {id: user.id, bot: user.bot === true, system: user.system === true, staff: user.is_staff === true};
	}

	public async getRelationships(caller: FluxerCaller): Promise<FluxerRelationships | null> {
		const body = await this.get('/v1/users/@me/relationships', caller);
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

	private async get(path: string, caller: FluxerCaller): Promise<unknown | null> {
		let response: Response;
		try {
			response = await this.fetchImpl(`${this.baseUrl}${path}`, {
				headers: {
					Authorization: caller.authorization,
					Accept: 'application/json',
					[this.clientIpHeader]: caller.clientIp,
				},
				signal: AbortSignal.timeout(this.timeoutMs),
			});
		} catch {
			throw Errors.upstream('The Soverix API did not respond');
		}
		if (response.status === 401) {
			return null;
		}
		if (response.status === 403) {
			// Not an invalid token: e.g. a missing client IP or a restricted account. Surfaced as its
			// own error so it is not mistaken for a logged-out session.
			let fluxerCode: string | null = null;
			try {
				fluxerCode = ErrorBodySchema.parse(await response.json()).code ?? null;
			} catch {}
			this.logger.warn('Soverix API answered 403', {path, fluxer_code: fluxerCode});
			throw Errors.fluxerForbidden(fluxerCode);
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
