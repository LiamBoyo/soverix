// SPDX-License-Identifier: AGPL-3.0-or-later

import {AutomationApi, automationErrorText} from '@app/features/soverix_automation/AutomationApi';
import {
	isProtectionChanged,
	type ProtectionDraft,
	toProtectionBody,
} from '@app/features/soverix_automation/ProtectionDraft';
import type {SoverixProtectionResponse} from '@fluxer/schema/src/domains/guild/SoverixProtectionSchemas';
import {useCallback, useEffect, useMemo, useState} from 'react';

export interface ProtectionState {
	saved: SoverixProtectionResponse | null;
	draft: ProtectionDraft | null;
	changed: boolean;
	loadError: string | null;
	change: (update: (draft: ProtectionDraft) => ProtectionDraft) => void;
	reset: () => void;
	/** Throws what the API answered. */
	save: () => Promise<void>;
}

/** The settings tab holds this, so unsaved changes survive going back to the cards. */
export function useProtection(guildId: string, available: boolean): ProtectionState {
	const [saved, setSaved] = useState<SoverixProtectionResponse | null>(null);
	const [edited, setEdited] = useState<ProtectionDraft | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	useEffect(() => {
		if (!available) return;
		let active = true;
		AutomationApi.protection(guildId).then(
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
	const changed = useMemo(() => Boolean(saved && edited && isProtectionChanged(saved, edited)), [saved, edited]);
	const change = useCallback(
		(update: (draft: ProtectionDraft) => ProtectionDraft) =>
			setEdited((current) => {
				const base = current ?? saved;
				return base && update(base);
			}),
		[saved],
	);
	const reset = useCallback(() => setEdited(null), []);
	const save = async () => {
		if (!saved || !edited) return;
		setSaved(await AutomationApi.saveProtection(guildId, toProtectionBody(saved, edited)));
		setEdited(null);
	};
	return {saved, draft: edited ?? saved, changed, loadError, change, reset, save};
}
