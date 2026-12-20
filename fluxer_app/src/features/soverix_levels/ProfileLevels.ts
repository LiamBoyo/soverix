// SPDX-License-Identifier: AGPL-3.0-or-later

import {Logger} from '@app/features/platform/utils/AppLogger';
import {isNotPublic, LevelApi} from '@app/features/soverix_levels/LevelApi';
import type {SoverixLevelProgressResponse} from '@fluxer/schema/src/domains/user/SoverixLevelSchemas';
import {makeAutoObservable, observable, runInAction} from 'mobx';

const logger = new Logger('ProfileLevels');
const MAX_AGE_MS = 60_000;
const MAX_ENTRIES = 200;

type Entry = {state: 'loading'} | {state: 'hidden'} | {state: 'shown'; progress: SoverixLevelProgressResponse};

/** Profile levels of other users, cached for a minute. "hidden" covers every case the API keeps private. */
class ProfileLevelsStore {
	private entries = observable.map<string, Entry>();
	private loadedAt = new Map<string, number>();

	constructor() {
		makeAutoObservable<ProfileLevelsStore, 'loadedAt'>(this, {loadedAt: false}, {autoBind: true});
	}

	get(userId: string): Entry | undefined {
		return this.entries.get(userId);
	}

	ensure(userId: string): void {
		const at = this.loadedAt.get(userId);
		if (at !== undefined && Date.now() - at < MAX_AGE_MS) return;
		this.loadedAt.set(userId, Date.now());
		if (!this.entries.has(userId)) this.entries.set(userId, {state: 'loading'});
		this.trim();
		void this.load(userId);
	}

	/** After the own settings or a level-up changed what should be shown. */
	forget(userId: string): void {
		this.loadedAt.delete(userId);
		this.entries.delete(userId);
	}

	private async load(userId: string): Promise<void> {
		try {
			const progress = await LevelApi.profile(userId);
			runInAction(() => this.entries.set(userId, {state: 'shown', progress}));
		} catch (error) {
			if (!isNotPublic(error)) logger.warn('Could not load a profile level', error);
			runInAction(() => this.entries.set(userId, {state: 'hidden'}));
		}
	}

	private trim(): void {
		if (this.loadedAt.size <= MAX_ENTRIES) return;
		const oldest = [...this.loadedAt.entries()].sort((a, b) => a[1] - b[1]).slice(0, this.loadedAt.size - MAX_ENTRIES);
		for (const [userId] of oldest) this.forget(userId);
	}
}

export const ProfileLevels = new ProfileLevelsStore();
