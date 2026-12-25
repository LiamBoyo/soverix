// SPDX-License-Identifier: AGPL-3.0-or-later

import {failureCode} from '@app/features/platform/utils/ResponseInspection';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {SoverixWordFilterErrorCodes} from '@fluxer/constants/src/SoverixWordFilterConstants';

/** For upstream code: why the word filter refused a message, or null when it was something else. */
export function wordFilterBlockText(error: unknown, kind: 'send' | 'edit'): string | null {
	if (failureCode(error) !== SoverixWordFilterErrorCodes.BLOCKED) return null;
	return automationText(kind === 'send' ? 'wordsBlocked' : 'wordsBlockedEdit');
}
