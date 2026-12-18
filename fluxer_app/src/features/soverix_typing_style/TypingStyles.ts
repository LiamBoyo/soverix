// SPDX-License-Identifier: AGPL-3.0-or-later

import SessionManager from '@app/features/platform/state/AuthSession';
import {Logger} from '@app/features/platform/utils/AppLogger';
import {TypingStyleApi} from '@app/features/soverix_typing_style/TypingStyleApi';
import type {
	SoverixOwnTypingStyleResponse,
	SoverixTypingStyle,
	SoverixTypingStyleEmoji,
} from '@fluxer/schema/src/domains/user/SoverixTypingStyleSchemas';
import {makeAutoObservable, observable, reaction, runInAction} from 'mobx';

const logger = new Logger('TypingStyles');
const MAX_AGE_MS = 5 * 60_000;
const RETRY_MIN_MS = 2_000;
const MAX_REMEMBERED_STYLES = 2_000;

export const typingStyleEmojiKey = (emoji: SoverixTypingStyleEmoji) => ('id' in emoji ? emoji.id : emoji.name);

/**
 * Custom typing indicators (Soverix). TYPING_START brings the style of the typist; the instance switch and the
 * user's own settings come from the API. Everything stays off until the API says otherwise.
 */
class TypingStylesStore {
	enabled = false;
	/** The user's own choice, synced through the API. */
	own: SoverixOwnTypingStyleResponse | null = null;
	/** Styles of others, by user id, as the last TYPING_START brought them. */
	private readonly byUser = observable.map<string, SoverixTypingStyle>({}, {deep: false});
	/** Emojis that did not load. A style with any of them falls back to the default dots. */
	private readonly brokenEmojis = observable.set<string>();
	private checkedAt = 0;
	private checkedUserId: string | null = null;
	private retryTimer: ReturnType<typeof setTimeout> | null = null;
	private retryDelayMs = RETRY_MIN_MS;

	constructor() {
		makeAutoObservable<TypingStylesStore, 'checkedAt' | 'checkedUserId' | 'retryTimer' | 'retryDelayMs'>(
			this,
			{checkedAt: false, checkedUserId: false, retryTimer: false, retryDelayMs: false},
			{autoBind: true},
		);
	}

	get showOthers(): boolean {
		return this.own?.show_others ?? true;
	}

	/** Records what a TYPING_START carried. A missing field (older API) counts as the default indicator. */
	record(userId: string, style: SoverixTypingStyle | null | undefined): void {
		this.ensure();
		if (!style) {
			this.byUser.delete(userId);
			return;
		}
		this.byUser.delete(userId);
		if (this.byUser.size >= MAX_REMEMBERED_STYLES) {
			const oldest = this.byUser.keys().next().value;
			if (oldest !== undefined) this.byUser.delete(oldest);
		}
		this.byUser.set(userId, style);
	}

	/** The style to show for a user, or null for the default indicator. */
	styleFor(userId: string): SoverixTypingStyle | null {
		if (!this.enabled || !this.showOthers) return null;
		return this.byUser.get(userId) ?? null;
	}

	hasBrokenEmoji(style: SoverixTypingStyle): boolean {
		return style.emojis.some((emoji) => this.brokenEmojis.has(typingStyleEmojiKey(emoji)));
	}

	markEmojiBroken(emoji: SoverixTypingStyleEmoji): void {
		this.brokenEmojis.add(typingStyleEmojiKey(emoji));
	}

	setOwn(own: SoverixOwnTypingStyleResponse): void {
		this.own = own;
		const userId = SessionManager.userId;
		if (userId) this.record(userId, own.style);
	}

	/** Asks the API when the answer is missing or old. Cheap to call often. */
	ensure(): void {
		const userId = SessionManager.userId;
		if (!userId || !SessionManager.token) return;
		if (this.checkedUserId === userId && Date.now() - this.checkedAt < MAX_AGE_MS) return;
		if (this.checkedUserId !== userId) this.own = null;
		this.checkedUserId = userId;
		this.checkedAt = Date.now();
		void this.load(userId);
	}

	private async load(userId: string): Promise<void> {
		try {
			const {enabled} = await TypingStyleApi.config();
			const own = enabled ? await TypingStyleApi.own() : null;
			if (this.checkedUserId !== userId) return;
			runInAction(() => {
				this.enabled = enabled;
				this.own = own;
			});
			this.retryDelayMs = RETRY_MIN_MS;
		} catch (error) {
			logger.warn('Could not load the typing indicator settings', error);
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

const TypingStyles = new TypingStylesStore();
// Wait for the gateway: at boot the session exists before the HTTP client can send its token.
reaction(
	() => (SessionManager.isConnected ? SessionManager.userId : null),
	() => TypingStyles.ensure(),
	{fireImmediately: true},
);

export default TypingStyles;
