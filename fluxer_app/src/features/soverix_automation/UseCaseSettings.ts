// SPDX-License-Identifier: AGPL-3.0-or-later

import {AutomationApi, automationErrorText} from '@app/features/soverix_automation/AutomationApi';
import CaseAccess from '@app/features/soverix_automation/CaseAccess';
import {cleanCaseReasons} from '@app/features/soverix_automation/CaseReasons';
import type {SoverixCaseAccessKey} from '@fluxer/constants/src/SoverixCaseConstants';
import type {
	SoverixCaseSettings,
	SoverixCaseSettingsResponse,
} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
import {useCallback, useEffect, useState} from 'react';

/** `reset_access`: the locked rows that go back to the default. */
export type CaseSettingsDraft = SoverixCaseSettings & {reset_access?: Array<SoverixCaseAccessKey>};

export interface CaseSettingsState {
	saved: SoverixCaseSettingsResponse | null;
	draft: CaseSettingsDraft | null;
	changed: boolean;
	loadError: string | null;
	change: (patch: Partial<CaseSettingsDraft>) => void;
	reset: () => void;
	/** Throws what the API answered. */
	save: () => Promise<void>;
}

const toBody = ({enabled, retention_days, log_channel_id, reasons, access, reset_access = []}: CaseSettingsDraft) => ({
	enabled,
	retention_days,
	log_channel_id,
	// Missing in the answer of an older API.
	reasons: cleanCaseReasons(reasons ?? []),
	access: {warn: [...access.warn].sort(), view: [...access.view].sort(), manage: [...access.manage].sort()},
	reset_access: [...reset_access].sort(),
});

/** The settings tab holds this, like UseWordFilter. */
export function useCaseSettings(guildId: string, available: boolean): CaseSettingsState {
	const [saved, setSaved] = useState<SoverixCaseSettingsResponse | null>(null);
	const [edited, setEdited] = useState<CaseSettingsDraft | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	useEffect(() => {
		if (!available) return;
		let active = true;
		AutomationApi.caseSettings(guildId).then(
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
	const change = useCallback(
		(patch: Partial<CaseSettingsDraft>) =>
			setEdited((current) => {
				const base = current ?? saved;
				return base && {...base, ...patch};
			}),
		[saved],
	);
	const reset = useCallback(() => setEdited(null), []);
	const save = async () => {
		if (!edited) return;
		setSaved(await AutomationApi.saveCaseSettings(guildId, toBody(edited)));
		setEdited(null);
		CaseAccess.refresh(guildId);
	};
	return {
		saved,
		draft: edited ?? saved,
		changed: Boolean(saved && edited && JSON.stringify(toBody(saved)) !== JSON.stringify(toBody(edited))),
		loadError,
		change,
		reset,
		save,
	};
}
