// SPDX-License-Identifier: AGPL-3.0-or-later

import Navigation from '@app/features/navigation/state/Navigation';
import SessionManager from '@app/features/platform/state/AuthSession';
import {Logger} from '@app/features/platform/utils/AppLogger';
import {OnboardingApi} from '@app/features/soverix_onboarding/OnboardingApi';
import type {
	SoverixOnboardingListResponse,
	SoverixOnboardingState,
	SoverixOnboardingStateEvent,
} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';
import {makeAutoObservable, observable, reaction, runInAction} from 'mobx';

const logger = new Logger('Onboardings');
const MAX_AGE_MS = 5 * 60_000;
const RETRY_MIN_MS = 2_000;

type OnboardingEntry = SoverixOnboardingListResponse['guilds'][number];

/** The communities with an onboarding, and where the user is in it. Empty while the instance has it turned off. */
class OnboardingsStore {
	enabled = false;
	private readonly entries = observable.map<string, OnboardingEntry>(undefined, {deep: false});
	private userId: string | null = null;
	private loadedAt = 0;
	private request: Promise<void> | null = null;
	private retryTimer: ReturnType<typeof setTimeout> | null = null;
	private retryDelayMs = RETRY_MIN_MS;

	constructor() {
		makeAutoObservable<OnboardingsStore, 'userId' | 'loadedAt' | 'request' | 'retryTimer' | 'retryDelayMs'>(
			this,
			{userId: false, loadedAt: false, request: false, retryTimer: false, retryDelayMs: false},
			{autoBind: true},
		);
	}

	get(guildId: string): OnboardingEntry | null {
		return (this.enabled && this.entries.get(guildId)) || null;
	}

	/** Whether the user has to accept the rules of the community before they can write there. */
	isRulesPending(guildId: string | null | undefined): boolean {
		return Boolean(guildId) && this.get(guildId as string)?.state?.rules_pending === true;
	}

	isUnfinished(guildId: string): boolean {
		return this.get(guildId)?.state?.finished === false;
	}

	/** Cheap to call often. */
	async ensure(maxAgeMs = MAX_AGE_MS): Promise<void> {
		const userId = SessionManager.userId;
		if (!userId || !SessionManager.token) return;
		if (this.userId !== userId) this.reset(userId);
		if (this.request) return this.request;
		if (Date.now() - this.loadedAt < maxAgeMs) return;
		this.request = this.load(userId).finally(() => {
			this.request = null;
		});
		return this.request;
	}

	setState(guildId: string, state: SoverixOnboardingState | null): void {
		const known = this.entries.get(guildId);
		// A community the user joined since the list was loaded. The rest comes with the next one.
		if (!known) this.loadedAt = 0;
		this.entries.set(guildId, {
			guild_id: guildId,
			has_rules: known?.has_rules ?? state?.rules_pending === true,
			has_roles: known?.has_roles ?? false,
			state,
		});
	}

	/** SOVERIX_ONBOARDING_STATE: this or another device of the user went on with it. */
	handleState({guild_id: guildId, state}: SoverixOnboardingStateEvent): void {
		this.setState(guildId, state);
	}

	private reset(userId: string): void {
		this.userId = userId;
		this.enabled = false;
		this.loadedAt = 0;
		this.request = null;
		this.entries.clear();
	}

	private async load(userId: string): Promise<void> {
		try {
			const {enabled} = await OnboardingApi.config();
			const guilds = enabled ? (await OnboardingApi.list()).guilds : [];
			if (this.userId !== userId) return;
			this.loadedAt = Date.now();
			this.retryDelayMs = RETRY_MIN_MS;
			runInAction(() => {
				this.enabled = enabled;
				this.entries.replace(guilds.map((entry) => [entry.guild_id, entry]));
			});
		} catch (error) {
			logger.warn('Could not load the onboardings', error);
			if (this.userId === userId) this.scheduleRetry();
		}
	}

	private scheduleRetry(): void {
		if (this.retryTimer !== null) return;
		const delay = this.retryDelayMs;
		this.retryDelayMs = Math.min(delay * 2, MAX_AGE_MS);
		this.retryTimer = setTimeout(() => {
			this.retryTimer = null;
			void this.ensure();
		}, delay);
	}
}

const Onboardings = new OnboardingsStore();
// Wait for the gateway: at boot the session exists before the HTTP client can send its token. After a reconnect the
// events of the meantime are lost.
reaction(
	() => (SessionManager.isConnected ? SessionManager.userId : null),
	(userId) => userId && void Onboardings.ensure(0),
	{fireImmediately: true},
);
reaction(
	() => Navigation.guildId,
	() => void Onboardings.ensure(),
);

export default Onboardings;
