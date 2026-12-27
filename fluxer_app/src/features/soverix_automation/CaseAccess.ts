// SPDX-License-Identifier: AGPL-3.0-or-later

import SessionManager from '@app/features/platform/state/AuthSession';
import {Logger} from '@app/features/platform/utils/AppLogger';
import AutomationAccess from '@app/features/soverix_automation/AutomationAccess';
import {AutomationApi} from '@app/features/soverix_automation/AutomationApi';
import type {SoverixCaseAccessResponse} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
import {makeAutoObservable, observable, runInAction} from 'mobx';
import {useEffect} from 'react';

const logger = new Logger('CaseAccess');
const MAX_AGE_MS = 60_000;

interface Entry {
	askedAt: number;
	access: SoverixCaseAccessResponse | null;
}

/** What the user may do with the warnings and cases of each community. Only the API knows, it decides again every time. */
class CaseAccessStore {
	private readonly entries = observable.map<string, Entry>({}, {deep: false});

	constructor() {
		makeAutoObservable(this, {}, {autoBind: true});
	}

	private keyOf(guildId: string): string {
		return `${SessionManager.userId}:${guildId}`;
	}

	get(guildId: string): SoverixCaseAccessResponse | null {
		return this.entries.get(this.keyOf(guildId))?.access ?? null;
	}

	/** Asks when the answer is missing or old. Cheap to call often. */
	ensure(guildId: string): void {
		const entry = this.entries.get(this.keyOf(guildId));
		if (!entry || Date.now() - entry.askedAt >= MAX_AGE_MS) this.refresh(guildId);
	}

	refresh(guildId: string): void {
		const key = this.keyOf(guildId);
		const askedAt = Date.now();
		// The old answer stays until the new one is here.
		this.entries.set(key, {askedAt, access: this.entries.get(key)?.access ?? null});
		void this.load(guildId, key, askedAt);
	}

	private async load(guildId: string, key: string, askedAt: number): Promise<void> {
		let access: SoverixCaseAccessResponse | null = null;
		try {
			access = await AutomationApi.caseAccess(guildId);
		} catch (error) {
			logger.warn('Could not load the access to the cases', error);
		}
		if (this.entries.get(key)?.askedAt !== askedAt) return;
		runInAction(() => this.entries.set(key, {askedAt, access}));
	}
}

const CaseAccess = new CaseAccessStore();

export default CaseAccess;

/** For an observer. null while it is not known, and when no module that gives warnings is on. */
export function useCaseAccess(guildId: string | null): SoverixCaseAccessResponse | null {
	const available = AutomationAccess.wordFilter || AutomationAccess.protection || AutomationAccess.caseLog;
	useEffect(() => AutomationAccess.ensure(), []);
	useEffect(() => {
		if (available && guildId) CaseAccess.ensure(guildId);
	}, [guildId, available]);
	return available && guildId ? CaseAccess.get(guildId) : null;
}
