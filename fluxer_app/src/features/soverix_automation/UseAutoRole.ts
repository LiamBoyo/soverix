// SPDX-License-Identifier: AGPL-3.0-or-later

import {AutomationApi, automationErrorText} from '@app/features/soverix_automation/AutomationApi';
import type {
	SoverixAutoRoleResponse,
	SoverixAutoRoleSettings,
} from '@fluxer/schema/src/domains/guild/SoverixAutoRoleSchemas';
import {useCallback, useEffect, useState} from 'react';

export interface AutoRoleState {
	saved: SoverixAutoRoleResponse | null;
	draft: SoverixAutoRoleSettings | null;
	changed: boolean;
	loadError: string | null;
	change: (patch: Partial<SoverixAutoRoleSettings>) => void;
	reset: () => void;
	/** Throws what the API answered. */
	save: () => Promise<void>;
}

const toBody = ({enabled, role_ids, delay_minutes, accept_role_id, accept_rules}: SoverixAutoRoleSettings) => ({
	enabled,
	role_ids: [...role_ids].sort(),
	delay_minutes,
	accept_role_id,
	accept_rules,
});

/** The settings tab holds this, like UseWordFilter. */
export function useAutoRole(guildId: string, available: boolean): AutoRoleState {
	const [saved, setSaved] = useState<SoverixAutoRoleResponse | null>(null);
	const [edited, setEdited] = useState<SoverixAutoRoleSettings | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	useEffect(() => {
		if (!available) return;
		let active = true;
		AutomationApi.autoRole(guildId).then(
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
		(patch: Partial<SoverixAutoRoleSettings>) =>
			setEdited((current) => {
				const base = current ?? saved;
				return base && {...base, ...patch};
			}),
		[saved],
	);
	const reset = useCallback(() => setEdited(null), []);
	const save = async () => {
		if (!edited) return;
		setSaved(await AutomationApi.saveAutoRole(guildId, toBody(edited)));
		setEdited(null);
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
