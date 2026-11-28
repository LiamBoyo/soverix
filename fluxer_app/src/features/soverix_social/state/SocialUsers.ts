// SPDX-License-Identifier: AGPL-3.0-or-later

import {http} from '@app/features/platform/transport/RestTransport';
import {Logger} from '@app/features/platform/utils/AppLogger';
import Users from '@app/features/user/state/Users';
import type {User as WireUser} from '@fluxer/schema/src/domains/user/UserResponseSchemas';

const logger = new Logger('SocialUsers');
const BATCH_DELAY_MS = 25;
const MAX_PARALLEL = 4;

/**
 * Social responses carry user ids only. Friends are already in the Users store from the
 * gateway; likers and commenters may be friends of the author the viewer does not know,
 * so missing users are fetched (GET /users/{id}, the regular Fluxer API) and cached.
 */
class SocialUsersLoader {
	private readonly requested = new Set<string>();
	private readonly queue = new Set<string>();
	private timer: ReturnType<typeof setTimeout> | null = null;

	public ensure(userIds: Iterable<string | null | undefined>): void {
		for (const userId of userIds) {
			if (!userId || this.requested.has(userId) || Users.getUser(userId)) continue;
			this.requested.add(userId);
			this.queue.add(userId);
		}
		if (this.queue.size > 0 && this.timer === null) {
			this.timer = setTimeout(() => void this.flush(), BATCH_DELAY_MS);
		}
	}

	private async flush(): Promise<void> {
		this.timer = null;
		const ids = [...this.queue];
		this.queue.clear();
		for (let i = 0; i < ids.length; i += MAX_PARALLEL) {
			await Promise.all(ids.slice(i, i + MAX_PARALLEL).map((id) => this.fetchOne(id)));
		}
	}

	private async fetchOne(userId: string): Promise<void> {
		try {
			const response = await http.get<WireUser>(`/users/${userId}`);
			Users.cacheUsers([response.body]);
		} catch (error) {
			// Leave it in `requested` so an unknown or deleted user is not refetched on every render.
			logger.warn(`Could not load user ${userId}`, error);
		}
	}
}

export const SocialUsers = new SocialUsersLoader();
