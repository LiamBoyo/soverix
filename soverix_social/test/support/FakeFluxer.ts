// SPDX-License-Identifier: AGPL-3.0-or-later

import type {FluxerApi, FluxerCurrentUser, FluxerRelationships} from '../../src/fluxer/FluxerClient.ts';

/**
 * In-memory stand-in for the Fluxer API. Mirrors the Fluxer rules Social relies on:
 * friendship is symmetric, and blocking ends an existing friendship
 * (fluxer_api UserRelationshipService.blockUser -> endFriendship).
 */
export class FakeFluxer implements FluxerApi {
	private readonly tokens = new Map<string, FluxerCurrentUser>();
	private readonly friends = new Map<string, Set<string>>();
	private readonly blocks = new Map<string, Set<string>>();
	public currentUserCalls = 0;
	public relationshipCalls = 0;

	public addUser(id: string, options: {bot?: boolean; system?: boolean} = {}): string {
		const token = `token-${id}`;
		this.tokens.set(token, {id, bot: options.bot ?? false, system: options.system ?? false});
		return token;
	}

	public befriend(a: string, b: string): void {
		this.set(this.friends, a).add(b);
		this.set(this.friends, b).add(a);
	}

	public unfriend(a: string, b: string): void {
		this.set(this.friends, a).delete(b);
		this.set(this.friends, b).delete(a);
	}

	public block(blocker: string, blocked: string): void {
		this.unfriend(blocker, blocked);
		this.set(this.blocks, blocker).add(blocked);
	}

	public async getCurrentUser(authorization: string): Promise<FluxerCurrentUser | null> {
		this.currentUserCalls += 1;
		return this.tokens.get(authorization) ?? null;
	}

	public async getRelationships(authorization: string): Promise<FluxerRelationships | null> {
		this.relationshipCalls += 1;
		const user = this.tokens.get(authorization);
		if (user === undefined) {
			return null;
		}
		return {
			friendIds: [...(this.friends.get(user.id) ?? [])],
			blockedIds: [...(this.blocks.get(user.id) ?? [])],
		};
	}

	private set(map: Map<string, Set<string>>, key: string): Set<string> {
		let value = map.get(key);
		if (value === undefined) {
			value = new Set();
			map.set(key, value);
		}
		return value;
	}
}
