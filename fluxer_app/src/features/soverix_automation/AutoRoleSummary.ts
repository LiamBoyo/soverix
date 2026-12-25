// SPDX-License-Identifier: AGPL-3.0-or-later

import {type AutomationTextKey, automationText} from '@app/features/soverix_automation/AutomationMessages';
import {durationText} from '@app/features/soverix_automation/WordFilterDuration';

interface AutoRoleSummaryInput {
	roleNames: ReadonlyArray<string>;
	delayMinutes: number;
	needsAcceptance: boolean;
}

/** One pass, so a role name that looks like a part is left alone. */
const fill = (key: AutomationTextKey, values: Readonly<Record<string, string>>) =>
	automationText(key).replace(/\{(\w+)\}/gu, (match, name: string) => values[name] ?? match);

/** The Hungarian article goes by the sound: az Alap, az 1. szint, a Tag. English has no use for it. */
const article = (name: string) => (/^[^\p{L}\p{N}]*[aáeéiíoóöőuúüű15]/iu.test(name) ? 'az' : 'a');

/** The settings in one sentence. */
export function autoRoleSummary({roleNames, delayMinutes, needsAcceptance}: AutoRoleSummaryInput): string {
	const [first] = roleNames;
	if (first === undefined) return automationText('rolesSummaryEmpty');
	return fill('rolesSummary', {
		when:
			delayMinutes === 0
				? automationText('rolesSummaryNow')
				: fill('rolesSummaryLater', {length: durationText(delayMinutes)}),
		roles:
			roleNames.length === 1
				? fill('rolesSummaryOne', {article: article(first), role: first})
				: fill('rolesSummaryMany', {roles: roleNames.join(', ')}),
		accept: needsAcceptance ? automationText('rolesSummaryAccept') : '',
	});
}
