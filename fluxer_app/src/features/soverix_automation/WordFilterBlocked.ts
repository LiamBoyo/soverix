// SPDX-License-Identifier: AGPL-3.0-or-later

import {failureCode, failureContext} from '@app/features/platform/utils/ResponseInspection';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {durationText} from '@app/features/soverix_automation/WordFilterDuration';
import {SoverixWordFilterErrorCodes} from '@fluxer/constants/src/SoverixWordFilterConstants';

/** For upstream code: why the word filter refused a message, or null when it was something else. */
export function wordFilterBlockText(error: unknown, kind: 'send' | 'edit'): string | null {
	if (failureCode(error) !== SoverixWordFilterErrorCodes.BLOCKED) return null;
	const {warnings, warning_limit: limit, timeout_minutes: minutes} = failureContext(error) ?? {};
	const parts = [automationText(kind === 'send' ? 'wordsBlocked' : 'wordsBlockedEdit')];
	if (typeof minutes === 'number') parts.push(`${automationText('wordsGotTimeout')} ${durationText(minutes)}.`);
	else if (typeof warnings === 'number') {
		parts.push(`${automationText('wordsGotWarning')}${typeof limit === 'number' ? ` (${warnings}/${limit})` : ''}.`);
	}
	return parts.join(' ');
}
