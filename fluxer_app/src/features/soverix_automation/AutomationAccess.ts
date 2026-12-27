// SPDX-License-Identifier: AGPL-3.0-or-later

import SessionManager from '@app/features/platform/state/AuthSession';
import {Logger} from '@app/features/platform/utils/AppLogger';
import {AutomationApi} from '@app/features/soverix_automation/AutomationApi';
import {setAutomationSender} from '@app/features/soverix_automation/AutomationSender';
import {makeAutoObservable, reaction, runInAction} from 'mobx';

const logger = new Logger('AutomationAccess');
const MAX_AGE_MS = 5 * 60_000;
const RETRY_MIN_MS = 2_000;

/** Whether community automation is turned on for this instance (Admin Panel). Off until the API says otherwise. */
class AutomationAccessStore {
	enabled = false;
	/** The word filter has a switch of its own. */
	wordFilter = false;
	/** So do the automatic roles. */
	autoRole = false;
	/** And the message protection. */
	protection = false;
	/** And the case log. */
	caseLog = false;
	private checkedAt = 0;
	private checkedUserId: string | null = null;
	private retryTimer: ReturnType<typeof setTimeout> | null = null;
	private retryDelayMs = RETRY_MIN_MS;

	constructor() {
		makeAutoObservable<AutomationAccessStore, 'checkedAt' | 'checkedUserId' | 'retryTimer' | 'retryDelayMs'>(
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

	private async load(userId: string): Promise<void> {
		try {
			const config = await AutomationApi.config();
			if (this.checkedUserId !== userId) return;
			runInAction(() => {
				this.enabled = config.enabled;
				this.wordFilter = config.word_filter === true;
				this.autoRole = config.auto_role === true;
				this.protection = config.protection === true;
				this.caseLog = config.case_log === true;
				setAutomationSender(config.sender ?? null);
			});
			this.retryDelayMs = RETRY_MIN_MS;
		} catch (error) {
			logger.warn('Could not load the automation config', error);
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

const AutomationAccess = new AutomationAccessStore();
// Wait for the gateway: at boot the session exists before the HTTP client can send its token.
reaction(
	() => (SessionManager.isConnected ? SessionManager.userId : null),
	() => AutomationAccess.ensure(),
	{fireImmediately: true},
);

export default AutomationAccess;
