// SPDX-License-Identifier: AGPL-3.0-or-later

import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {SOVERIX_CASE_MAX_REASONS, SOVERIX_CASE_TEXT_MAX_LENGTH} from '@fluxer/constants/src/SoverixCaseConstants';

const SAMPLES = [
	'casesReasonSample_spam',
	'casesReasonSample_insult',
	'casesReasonSample_harassment',
	'casesReasonSample_advertising',
	'casesReasonSample_offtopic',
] as const;

/** What is saved: no empty line, and nothing twice. */
export const cleanCaseReasons = (reasons: ReadonlyArray<string>): Array<string> => [
	...new Set(reasons.map((reason) => reason.replace(/\s+/gu, ' ').trim()).filter(Boolean)),
];

/** The examples in the language of the user, after what is there already. */
export const withCaseReasonSamples = (reasons: ReadonlyArray<string>): Array<string> =>
	cleanCaseReasons([...reasons, ...SAMPLES.map((key) => automationText(key))]).slice(0, SOVERIX_CASE_MAX_REASONS);

/** A click on another ready reason replaces the first one, but never what somebody wrote. */
export function addCaseReason(text: string, reason: string, reasons: ReadonlyArray<string>): string {
	const written = text.trim();
	if (written === '' || reasons.includes(written)) return reason;
	const added = `${written} ${reason}`;
	return added.length > SOVERIX_CASE_TEXT_MAX_LENGTH ? text : added;
}
