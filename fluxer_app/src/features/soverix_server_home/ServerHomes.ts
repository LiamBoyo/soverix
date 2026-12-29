// SPDX-License-Identifier: AGPL-3.0-or-later

import Guilds from '@app/features/guild/state/Guilds';
import Navigation from '@app/features/navigation/state/Navigation';
import SessionManager from '@app/features/platform/state/AuthSession';
import {Logger} from '@app/features/platform/utils/AppLogger';
import {ServerHomeApi} from '@app/features/soverix_server_home/ServerHomeApi';
import Users from '@app/features/user/state/Users';
import {isSoverixHomeShown} from '@fluxer/constants/src/SoverixServerHomeRules';
import type {SoverixHomeResponse} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';
import {makeAutoObservable, observable, reaction, runInAction} from 'mobx';

const logger = new Logger('ServerHomes');
const MAX_AGE_MS = 5 * 60_000;
/** How long a failed request counts as an answer. */
const FAILED_MAX_AGE_MS = 30_000;
const RETRY_MIN_MS = 2_000;

interface HomeEntry {
	/** null: the last request failed. */
	home: SoverixHomeResponse | null;
	loadedAt: number;
}

/** The home pages of the communities, and whether the instance has them at all (Admin Panel). */
class ServerHomesStore {
	enabled = false;
	/** The guild whose page is open in a modal (mobile). */
	openModalGuildId: string | null = null;
	private readonly entries = observable.map<string, HomeEntry>(undefined, {deep: false});
	/** Where the invite of somebody who has just joined leads. */
	private readonly continueChannels = observable.map<string, string>();
	private userId: string | null = null;
	private configLoadedAt = 0;
	private configRequest: Promise<void> | null = null;
	private readonly homeRequests = new Map<string, Promise<SoverixHomeResponse | null>>();
	private retryTimer: ReturnType<typeof setTimeout> | null = null;
	private retryDelayMs = RETRY_MIN_MS;

	constructor() {
		makeAutoObservable<
			ServerHomesStore,
			'userId' | 'configLoadedAt' | 'configRequest' | 'homeRequests' | 'retryTimer' | 'retryDelayMs'
		>(
			this,
			{
				userId: false,
				configLoadedAt: false,
				configRequest: false,
				homeRequests: false,
				retryTimer: false,
				retryDelayMs: false,
			},
			{autoBind: true},
		);
	}

	/** undefined: not known yet. null: could not be loaded. */
	getHome(guildId: string): SoverixHomeResponse | null | undefined {
		return this.entries.get(guildId)?.home;
	}

	/** Whether the community has a page that this member can open. */
	isShown(guildId: string): boolean {
		return this.enabled && Guilds.getGuild(guildId)?.visiting !== true && isSoverixHomeShown(this.getHome(guildId));
	}

	getContinueChannelId(guildId: string): string | null {
		return this.continueChannels.get(guildId) ?? null;
	}

	setContinueChannelId(guildId: string, channelId: string | null): void {
		if (channelId === null) this.continueChannels.delete(guildId);
		else this.continueChannels.set(guildId, channelId);
	}

	setOpenModalGuildId(guildId: string | null): void {
		this.openModalGuildId = guildId;
	}

	/** Asks the API whether the instance has home pages. Cheap to call often. */
	async ensureConfig(): Promise<void> {
		const userId = SessionManager.userId;
		if (!userId || !SessionManager.token) return;
		if (this.userId !== userId) this.reset(userId);
		if (this.configRequest) return this.configRequest;
		if (Date.now() - this.configLoadedAt < MAX_AGE_MS) return;
		this.configRequest = this.loadConfig(userId).finally(() => {
			this.configRequest = null;
		});
		return this.configRequest;
	}

	/** Loads the page of a community when it is missing or older than `maxAgeMs`. */
	async ensureHome(guildId: string, maxAgeMs = MAX_AGE_MS): Promise<SoverixHomeResponse | null> {
		await this.ensureConfig();
		if (!this.enabled) return null;
		const entry = this.entries.get(guildId);
		const maxAge = entry?.home ? maxAgeMs : Math.min(maxAgeMs, FAILED_MAX_AGE_MS);
		if (entry && Date.now() - entry.loadedAt < maxAge) return entry.home;
		const running = this.homeRequests.get(guildId);
		if (running) return running;
		const request = this.loadHome(guildId).finally(() => this.homeRequests.delete(guildId));
		this.homeRequests.set(guildId, request);
		return request;
	}

	setHome(guildId: string, home: SoverixHomeResponse | null): void {
		const team = home?.blocks.flatMap((block) => block.team ?? []) ?? [];
		Users.cacheUsers(team.flatMap(({member}) => member?.user ?? []));
		this.entries.set(guildId, {home, loadedAt: Date.now()});
	}

	private reset(userId: string): void {
		this.userId = userId;
		this.enabled = false;
		this.configLoadedAt = 0;
		this.configRequest = null;
		this.entries.clear();
		this.continueChannels.clear();
		this.homeRequests.clear();
	}

	private async loadConfig(userId: string): Promise<void> {
		try {
			const {enabled} = await ServerHomeApi.config();
			if (this.userId !== userId) return;
			this.configLoadedAt = Date.now();
			this.retryDelayMs = RETRY_MIN_MS;
			runInAction(() => {
				this.enabled = enabled;
			});
		} catch (error) {
			logger.warn('Could not load the server home config', error);
			if (this.userId === userId) this.scheduleRetry();
		}
	}

	private async loadHome(guildId: string): Promise<SoverixHomeResponse | null> {
		const userId = this.userId;
		let home: SoverixHomeResponse | null = null;
		try {
			home = await ServerHomeApi.home(guildId);
		} catch (error) {
			logger.warn('Could not load the home page of a community', error);
		}
		if (this.userId !== userId) return null;
		this.setHome(guildId, home);
		return home;
	}

	private scheduleRetry(): void {
		if (this.retryTimer !== null) return;
		const delay = this.retryDelayMs;
		this.retryDelayMs = Math.min(delay * 2, MAX_AGE_MS);
		this.retryTimer = setTimeout(() => {
			this.retryTimer = null;
			void this.ensureConfig();
		}, delay);
	}
}

const ServerHomes = new ServerHomesStore();
// Wait for the gateway: at boot the session exists before the HTTP client can send its token.
reaction(
	() => (SessionManager.isConnected ? SessionManager.userId : null),
	() => void ServerHomes.ensureConfig(),
	{fireImmediately: true},
);
// Whoever has opened a channel does not need the way there any more.
reaction(
	() => (Navigation.channelId ? Navigation.guildId : null),
	(guildId) => {
		if (guildId) ServerHomes.setContinueChannelId(guildId, null);
	},
);

export default ServerHomes;
