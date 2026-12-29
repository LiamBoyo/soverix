// SPDX-License-Identifier: AGPL-3.0-or-later

import {ResettableStates} from '@app/features/app/state/ResettableStates';
import SessionManager from '@app/features/platform/state/AuthSession';
import {Logger} from '@app/features/platform/utils/AppLogger';
import {NewsApi} from '@app/features/soverix_news/NewsApi';
import {startNewsPopup, stopNewsPopup} from '@app/features/soverix_news/NewsPopup';
import type {SoverixNewsEntry, SoverixNewsStateEvent} from '@fluxer/schema/src/domains/instance/SoverixNewsSchemas';
import {makeAutoObservable, reaction, runInAction} from 'mobx';

const logger = new Logger('News');
/** Desktop clients run for days. The dot appears without a restart, the window does not. */
const REFRESH_MS = 60 * 60_000;
const RETRY_MIN_MS = 5_000;

/** What the user has not read. Everything stays hidden until the API says that the feature is on. */
class NewsStore {
	enabled = false;
	/** Staff can open the window for the drafts, also while the feature is off. */
	canPreview = false;
	autoShow = true;
	unread: Array<SoverixNewsEntry> = [];
	private timer: ReturnType<typeof setTimeout> | null = null;
	private retryDelayMs = RETRY_MIN_MS;
	private started = false;

	constructor() {
		makeAutoObservable<NewsStore, 'timer' | 'retryDelayMs' | 'started'>(
			this,
			{timer: false, retryDelayMs: false, started: false},
			{autoBind: true},
		);
	}

	get hasUnread(): boolean {
		return this.enabled && this.unread.length > 0;
	}

	get available(): boolean {
		return this.enabled || this.canPreview;
	}

	async refresh(): Promise<void> {
		const userId = SessionManager.userId;
		if (!userId || !SessionManager.token) return;
		const state = await NewsApi.state();
		if (SessionManager.userId !== userId) return;
		runInAction(() => {
			this.enabled = state.enabled;
			this.canPreview = state.can_preview;
			this.autoShow = state.auto_show;
			this.unread = state.unread;
		});
		// Once per start and account: later entries only get the dot.
		if (this.started) return;
		this.started = true;
		if (this.hasUnread && this.autoShow) startNewsPopup();
	}

	/** Asks the API now and then again from time to time. */
	watch(): void {
		this.stopTimer();
		const connected = () => SessionManager.isConnected && SessionManager.userId !== null;
		if (!connected()) return;
		const again = (delay: number) => {
			if (!connected()) return;
			this.stopTimer();
			this.timer = setTimeout(this.watch, delay);
		};
		this.refresh().then(
			() => {
				this.retryDelayMs = RETRY_MIN_MS;
				again(REFRESH_MS);
			},
			(error) => {
				logger.warn('Could not load the news', error);
				again(this.retryDelayMs);
				this.retryDelayMs = Math.min(this.retryDelayMs * 2, REFRESH_MS);
			},
		);
	}

	/** Hidden at once. When the API did not get it, the dot is back with the next refresh. */
	markRead(ids: ReadonlyArray<string>): void {
		if (ids.length === 0) return;
		this.forget(ids);
		NewsApi.markRead(ids).catch((error) => logger.warn('Could not mark the news as read', error));
	}

	async setAutoShow(autoShow: boolean): Promise<void> {
		const before = this.autoShow;
		this.autoShow = autoShow;
		try {
			await NewsApi.setAutoShow(autoShow);
		} catch (error) {
			logger.warn('Could not save the news setting', error);
			runInAction(() => {
				this.autoShow = before;
			});
			throw error;
		}
	}

	/** SOVERIX_NEWS_STATE: another device of the user read something or changed the setting. */
	handleState(data: unknown): void {
		const event = data as SoverixNewsStateEvent | null;
		if (Array.isArray(event?.read_ids)) this.forget(event.read_ids);
		if (typeof event?.auto_show === 'boolean') this.autoShow = event.auto_show;
	}

	reset(): void {
		this.stopTimer();
		stopNewsPopup();
		this.started = false;
		this.enabled = false;
		this.canPreview = false;
		this.autoShow = true;
		this.unread = [];
	}

	private forget(ids: ReadonlyArray<string>): void {
		this.unread = this.unread.filter(({id}) => !ids.includes(id));
	}

	private stopTimer(): void {
		if (this.timer !== null) clearTimeout(this.timer);
		this.timer = null;
	}
}

const News = new NewsStore();
ResettableStates.register(News, () => News.reset());
// Wait for the gateway: at boot the session exists before the HTTP client can send its token.
reaction(
	() => (SessionManager.isConnected ? SessionManager.userId : null),
	() => News.watch(),
	{fireImmediately: true},
);

export default News;
