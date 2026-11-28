// SPDX-License-Identifier: AGPL-3.0-or-later

import SessionManager from '@app/features/platform/state/AuthSession';
import {Logger} from '@app/features/platform/utils/AppLogger';
import {SocialApi, type SocialConfig} from '@app/features/soverix_social/api/SocialApi';
import {makeAutoObservable, runInAction} from 'mobx';

const logger = new Logger('SocialAccess');
const RETRY_MIN_MS = 30_000;
const RETRY_MAX_MS = 10 * 60_000;

export type SocialAccessStatus = 'unknown' | 'enabled' | 'disabled';

/**
 * Whether the signed-in user may use Social, from the service's `/v1/config`.
 * The service restricts Social to `SOCIAL_BETA_USER_IDS` when that is set, so the sidebar entry
 * and the page stay hidden until the service says this account is enabled. The answer is kept
 * per user id, so switching accounts asks again.
 */
class SocialAccessStore {
	config: SocialConfig | null = null;
	/** The last attempt to reach the service failed; a retry is scheduled. */
	loadFailed = false;
	private configUserId: string | null = null;
	private pendingUserId: string | null = null;
	private retryTimer: ReturnType<typeof setTimeout> | null = null;
	private retryDelayMs = RETRY_MIN_MS;

	constructor() {
		makeAutoObservable<SocialAccessStore, 'pendingUserId' | 'retryTimer' | 'retryDelayMs'>(
			this,
			{pendingUserId: false, retryTimer: false, retryDelayMs: false},
			{autoBind: true},
		);
	}

	/** The config for the current user, or `null` while it is not known yet. */
	get current(): SocialConfig | null {
		const userId = SessionManager.userId;
		return userId !== null && this.configUserId === userId ? this.config : null;
	}

	get status(): SocialAccessStatus {
		const config = this.current;
		if (config === null) return 'unknown';
		// Services from before the beta switch do not send `enabled`; they are open to everyone.
		return config.enabled === false ? 'disabled' : 'enabled';
	}

	/** Loads the config for the current user unless it is already known or on its way. */
	ensure(): void {
		const userId = SessionManager.userId;
		if (userId === null || !SessionManager.token) return;
		if (this.configUserId === userId || this.pendingUserId === userId) return;
		this.pendingUserId = userId;
		void this.load(userId);
	}

	/** The service answered SOCIAL_NOT_ENABLED to a request: hide Social for this user. */
	markDisabled(): void {
		const userId = SessionManager.userId;
		if (userId === null) return;
		this.config = {...(this.current ?? this.config ?? FALLBACK_CONFIG), enabled: false};
		this.configUserId = userId;
	}

	private async load(userId: string): Promise<void> {
		try {
			const config = await SocialApi.config();
			runInAction(() => {
				if (SessionManager.userId !== userId) return;
				this.config = config;
				this.configUserId = userId;
				this.loadFailed = false;
			});
			this.retryDelayMs = RETRY_MIN_MS;
		} catch (error) {
			logger.warn('Failed to load Social config', error);
			runInAction(() => {
				this.loadFailed = true;
			});
			this.scheduleRetry();
		} finally {
			if (this.pendingUserId === userId) this.pendingUserId = null;
		}
	}

	retryNow(): void {
		if (this.retryTimer !== null) {
			clearTimeout(this.retryTimer);
			this.retryTimer = null;
		}
		this.loadFailed = false;
		this.ensure();
	}

	private scheduleRetry(): void {
		if (this.retryTimer !== null) return;
		const delay = this.retryDelayMs;
		this.retryDelayMs = Math.min(this.retryDelayMs * 2, RETRY_MAX_MS);
		this.retryTimer = setTimeout(() => {
			runInAction(() => {
				this.retryTimer = null;
			});
			this.ensure();
		}, delay);
	}
}

const FALLBACK_CONFIG: SocialConfig = {
	enabled: false,
	beta: true,
	post_max_length: 2000,
	comment_max_length: 1000,
	max_media_per_post: 4,
	max_image_bytes: 10 * 1024 * 1024,
	accepted_image_types: ['image/jpeg', 'image/png', 'image/webp'],
	comment_policies: ['everyone', 'friends', 'nobody'],
};

export const SocialAccess = new SocialAccessStore();
