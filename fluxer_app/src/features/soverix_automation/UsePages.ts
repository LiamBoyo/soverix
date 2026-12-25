// SPDX-License-Identifier: AGPL-3.0-or-later

import {automationErrorText} from '@app/features/soverix_automation/AutomationApi';
import {useCallback, useEffect, useRef, useState} from 'react';

/** A list of the API that comes in pages. `fetchPage` has to be the same function every time. */
export function usePages<T extends {page: number}>(
	guildId: string,
	fetchPage: (guildId: string, page: number) => Promise<T>,
	allowed: boolean,
) {
	const [shown, setShown] = useState<T | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	// Only the answer to the last question counts.
	const question = useRef(0);
	const load = useCallback(
		async (page: number) => {
			const current = ++question.current;
			setLoading(true);
			try {
				const loaded = await fetchPage(guildId, page);
				if (question.current !== current) return;
				setShown(loaded);
				setError(null);
			} catch (failure) {
				if (question.current === current) setError(automationErrorText(failure));
			} finally {
				if (question.current === current) setLoading(false);
			}
		},
		[guildId, fetchPage],
	);
	useEffect(() => {
		if (allowed) void load(1);
		return () => {
			question.current++;
		};
	}, [allowed, load]);
	return {shown, error, loading, load, reload: () => void load(shown?.page ?? 1)};
}
