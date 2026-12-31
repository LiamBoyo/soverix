// SPDX-License-Identifier: AGPL-3.0-or-later

import Navigation from '@app/features/navigation/state/Navigation';
import SessionManager from '@app/features/platform/state/AuthSession';
import {Logger} from '@app/features/platform/utils/AppLogger';
import {ApplicationApi} from '@app/features/soverix_applications/ApplicationApi';
import type {
	SoverixApplicationOffer,
	SoverixApplicationStateEvent,
	SoverixOwnApplication,
} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';
import {makeAutoObservable, observable, observableRef, reaction, runInAction} from 'mobx';

const logger = new Logger('Applications');
const MAX_AGE_MS = 5 * 60_000;
const RETRY_MIN_MS = 2_000;

/** The applications of the user, the ones that were not sent yet, and the communities where they decide about others. */
class ApplicationsStore {
	/** Whether the instance has applications turned on. What was sent before can be read either way. */
	enabled = false;
	private readonly own = observable.map<string, SoverixOwnApplication>(undefined, {deep: false});
	private readonly open = observable.map<string, number>();
	offers: ReadonlyArray<SoverixApplicationOffer> = [];
	private userId: string | null = null;
	private loadedAt = 0;
	private request: Promise<void> | null = null;
	private retryTimer: ReturnType<typeof setTimeout> | null = null;
	private retryDelayMs = RETRY_MIN_MS;

	constructor() {
		makeAutoObservable<ApplicationsStore, 'userId' | 'loadedAt' | 'request' | 'retryTimer' | 'retryDelayMs'>(
			this,
			{
				offers: observableRef,
				userId: false,
				loadedAt: false,
				request: false,
				retryTimer: false,
				retryDelayMs: false,
			},
			{autoBind: true},
		);
	}

	get(guildId: string): SoverixOwnApplication | null {
		return this.own.get(guildId) ?? null;
	}

	/** The one that changed last comes first. */
	get list(): ReadonlyArray<SoverixOwnApplication> {
		return [...this.own.values()].sort((left, right) => right.changed_at.localeCompare(left.changed_at));
	}

	/** How many applications wait for a decision in the community. null: the user does not read them. */
	openCount(guildId: string): number | null {
		return this.open.get(guildId) ?? null;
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

	setApplication(guildId: string, application: SoverixOwnApplication | null): void {
		if (!application) {
			this.own.delete(guildId);
			return;
		}
		this.own.set(guildId, application);
		if (application.status === 'open' || application.status === 'approved') this.removeOffer(guildId);
	}

	removeOffer(guildId: string): void {
		this.offers = this.offers.filter(({guild}) => guild.id !== guildId);
	}

	setOpenCount(guildId: string, count: number): void {
		this.open.set(guildId, count);
	}

	/** SOVERIX_APPLICATION_STATE: somebody decided, or another device of the user changed it. */
	handleState({guild_id: guildId, application}: SoverixApplicationStateEvent): void {
		this.setApplication(guildId, application);
	}

	private reset(userId: string): void {
		this.userId = userId;
		this.enabled = false;
		this.loadedAt = 0;
		this.request = null;
		this.own.clear();
		this.open.clear();
		this.offers = [];
	}

	private async load(userId: string): Promise<void> {
		try {
			const {enabled, applications, offers, reviews} = await ApplicationApi.mine();
			if (this.userId !== userId) return;
			this.loadedAt = Date.now();
			this.retryDelayMs = RETRY_MIN_MS;
			runInAction(() => {
				this.enabled = enabled;
				this.own.replace(applications.map((application) => [application.guild.id, application]));
				this.open.replace(reviews.map(({guild_id: guildId, open}) => [guildId, open]));
				this.offers = offers;
			});
		} catch (error) {
			logger.warn('Could not load the applications', error);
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

const Applications = new ApplicationsStore();
// Wait for the gateway: at boot the session exists before the HTTP client can send its token. After a reconnect the
// events of the meantime are lost.
reaction(
	() => (SessionManager.isConnected ? SessionManager.userId : null),
	(userId) => userId && void Applications.ensure(0),
	{fireImmediately: true},
);
reaction(
	() => Navigation.guildId,
	() => void Applications.ensure(),
);

export default Applications;
