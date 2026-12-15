// SPDX-License-Identifier: AGPL-3.0-or-later

import SessionManager from '@app/features/platform/state/AuthSession';
import {Logger} from '@app/features/platform/utils/AppLogger';
import {GuildTagApi} from '@app/features/soverix_guild_tags/GuildTagApi';
import {makeAutoObservable, reaction, runInAction} from 'mobx';

const logger = new Logger('GuildTagAccess');
const MAX_AGE_MS = 5 * 60_000;

/** Whether guild tags are turned on for this instance (Admin Panel). Off until the API says otherwise. */
class GuildTagAccessStore {
	enabled = false;
	private checkedAt = 0;
	private checkedUserId: string | null = null;

	constructor() {
		makeAutoObservable<GuildTagAccessStore, 'checkedAt' | 'checkedUserId'>(
			this,
			{checkedAt: false, checkedUserId: false},
			{autoBind: true},
		);
	}

	/** Asks the API when the answer is missing or old. Cheap to call often. */
	ensure(): void {
		const userId = SessionManager.userId;
		if (!userId || !SessionManager.token) return;
		if (this.checkedUserId === userId && Date.now() - this.checkedAt < MAX_AGE_MS) return;
		this.checkedUserId = userId;
		this.checkedAt = Date.now();
		void this.load(userId);
	}

	private async load(userId: string): Promise<void> {
		try {
			const {enabled} = await GuildTagApi.config();
			if (this.checkedUserId !== userId) return;
			runInAction(() => {
				this.enabled = enabled;
			});
		} catch (error) {
			logger.warn('Could not load the guild tag config', error);
		}
	}
}

const GuildTagAccess = new GuildTagAccessStore();
reaction(
	() => (SessionManager.token ? SessionManager.userId : null),
	() => GuildTagAccess.ensure(),
	{fireImmediately: true},
);

export default GuildTagAccess;
