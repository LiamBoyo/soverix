// SPDX-License-Identifier: AGPL-3.0-or-later

import {AutomationApi, automationErrorText} from '@app/features/soverix_automation/AutomationApi';
import {
	isWordFilterChanged,
	toWordFilterBody,
	type WordFilterDraft,
} from '@app/features/soverix_automation/WordFilterDraft';
import type {SoverixWordFilterResponse} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {useCallback, useEffect, useMemo, useState} from 'react';

export interface WordFilterState {
	saved: SoverixWordFilterResponse | null;
	draft: WordFilterDraft | null;
	changed: boolean;
	loadError: string | null;
	change: (update: (draft: WordFilterDraft) => WordFilterDraft) => void;
	reset: () => void;
	/** Throws what the API answered. */
	save: () => Promise<void>;
}

/** The settings tab holds this, so unsaved words survive going back to the cards. */
export function useWordFilter(guildId: string, available: boolean): WordFilterState {
	const [saved, setSaved] = useState<SoverixWordFilterResponse | null>(null);
	const [edited, setEdited] = useState<WordFilterDraft | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	useEffect(() => {
		if (!available) return;
		let active = true;
		AutomationApi.wordFilter(guildId).then(
			(loaded) => {
				if (!active) return;
				setSaved(loaded);
				setLoadError(null);
			},
			(failure) => active && setLoadError(automationErrorText(failure)),
		);
		return () => {
			active = false;
		};
	}, [guildId, available]);
	const changed = useMemo(() => Boolean(saved && edited && isWordFilterChanged(saved, edited)), [saved, edited]);
	const change = useCallback(
		(update: (draft: WordFilterDraft) => WordFilterDraft) =>
			setEdited((current) => {
				const base = current ?? saved;
				return base && update(base);
			}),
		[saved],
	);
	const reset = useCallback(() => setEdited(null), []);
	const save = async () => {
		if (!saved || !edited) return;
		setSaved(await AutomationApi.saveWordFilter(guildId, toWordFilterBody(saved, edited)));
		setEdited(null);
	};
	return {saved, draft: edited ?? saved, changed, loadError, change, reset, save};
}
