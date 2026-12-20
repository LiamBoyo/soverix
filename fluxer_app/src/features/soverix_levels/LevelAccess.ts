// SPDX-License-Identifier: AGPL-3.0-or-later

import SessionManager from '@app/features/platform/state/AuthSession';
import {Logger} from '@app/features/platform/utils/AppLogger';
import {LevelApi} from '@app/features/soverix_levels/LevelApi';
import {makeAutoObservable, reaction, runInAction} from 'mobx';

const logger = new Logger('LevelAccess');
const MAX_AGE_MS = 5 * 60_000;
const RETRY_MIN_MS = 2_000;

/**
 * Whether LevelUP is visible on this instance: only in "on" mode (Admin Panel). In "off" and "shadow" the client
 * shows nothing at all. Off until the API says otherwise.
 */
class LevelAccessStore {
	enabled = false;
	private checkedAt = 0;
	private checkedUserId: string | null = null;
	private retryTimer: ReturnType<typeof setTimeout> | null = null;
	private retryDelayMs = RETRY_MIN_MS;

	constructor() {
		makeAutoObservable<LevelAccessStore, 'checkedAt' | 'checkedUserId' | 'retryTimer' | 'retryDelayMs'>(
			this,
			{checkedAt: false, checkedUserId: false, retryTimer: false, retryDelayMs: false},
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

	/** The API said LevelUP is off (e.g. staff switched it off since the last check). */
	markDisabled(): void {
		this.enabled = false;
	}

	private async load(userId: string): Promise<void> {
		try {
			const {enabled} = await LevelApi.config();
			if (this.checkedUserId !== userId) return;
			runInAction(() => {
				this.enabled = enabled;
			});
			this.retryDelayMs = RETRY_MIN_MS;
		} catch (error) {
			logger.warn('Could not load the LevelUP config', error);
			if (this.checkedUserId === userId) this.scheduleRetry();
		}
	}

	private scheduleRetry(): void {
		if (this.retryTimer !== null) return;
		const delay = this.retryDelayMs;
		this.retryDelayMs = Math.min(delay * 2, MAX_AGE_MS);
		this.retryTimer = setTimeout(() => {
			this.retryTimer = null;
			this.checkedAt = 0;
			this.ensure();
		}, delay);
	}
}

const LevelAccess = new LevelAccessStore();
// Wait for the gateway: at boot the session exists before the HTTP client can send its token.
reaction(
	() => (SessionManager.isConnected ? SessionManager.userId : null),
	() => LevelAccess.ensure(),
	{fireImmediately: true},
);

export default LevelAccess;
