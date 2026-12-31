// SPDX-License-Identifier: AGPL-3.0-or-later

import {failureCode, failureContext} from '@app/features/platform/utils/ResponseInspection';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {durationText} from '@app/features/soverix_automation/WordFilterDuration';
import {onboardingText} from '@app/features/soverix_onboarding/OnboardingMessages';
import {SoverixOnboardingErrorCodes} from '@fluxer/constants/src/SoverixOnboardingConstants';
import {SOVERIX_PROTECTION_RULES, SoverixProtectionErrorCodes} from '@fluxer/constants/src/SoverixProtectionConstants';
import {SoverixWordFilterErrorCodes} from '@fluxer/constants/src/SoverixWordFilterConstants';

function blockedText(error: unknown, kind: 'send' | 'edit'): string | null {
	const code = failureCode(error);
	if (code === SoverixWordFilterErrorCodes.BLOCKED) {
		const place = failureContext(error)?.place;
		if (place === 'nickname') return automationText('wordsBlockedNickname');
		if (place === 'thread') return automationText('wordsBlockedThread');
		return automationText(kind === 'send' ? 'wordsBlocked' : 'wordsBlockedEdit');
	}
	if (code === SoverixOnboardingErrorCodes.RULES_REQUIRED) {
		return onboardingText(failureContext(error)?.place === 'direct_message' ? 'blockedDirect' : 'blockedMessage');
	}
	if (code !== SoverixProtectionErrorCodes.BLOCKED) return null;
	const rule = SOVERIX_PROTECTION_RULES.find((name) => name === failureContext(error)?.rule);
	const result = automationText(kind === 'send' ? 'protectionNotSent' : 'protectionNotSaved');
	return rule ? `${automationText(`protectionBlocked_${rule}`)} ${result}` : result;
}

/** For upstream code: why the word filter or the message protection refused a message, or null when it was something else. */
export function wordFilterBlockText(error: unknown, kind: 'send' | 'edit'): string | null {
	const blocked = blockedText(error, kind);
	if (blocked === null) return null;
	const {warnings, warning_limit: limit, timeout_minutes: minutes} = failureContext(error) ?? {};
	const parts = [blocked];
	if (typeof minutes === 'number') parts.push(`${automationText('wordsGotTimeout')} ${durationText(minutes)}.`);
	else if (typeof warnings === 'number') {
		parts.push(`${automationText('wordsGotWarning')}${typeof limit === 'number' ? ` (${warnings}/${limit})` : ''}.`);
	}
	return parts.join(' ');
}

/** The same for the forms of upstream, about a nickname or a title. null: the form shows what it would show anyway. */
export const wordFilterFormBlockText = (error: unknown): string | null =>
	typeof failureContext(error)?.place === 'string' ? wordFilterBlockText(error, 'edit') : null;
