// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
	AuditLogDetailRow,
	AuditLogSentence,
	AuditLogTone,
} from '@app/features/guild/utils/guild_tabs/audit_log/AuditLogPresentationTypes';
import {readBoolean, readChange, readString} from '@app/features/guild/utils/guild_tabs/audit_log/AuditLogValues';
import {
	type OnboardingTextKey,
	onboardingDescriptor,
	onboardingText,
} from '@app/features/soverix_onboarding/OnboardingMessages';
import {
	isSoverixOnboardingSectionType,
	SOVERIX_ONBOARDING_AUDIT_KEYS as KEYS,
	SOVERIX_ONBOARDING_SECTION_TYPES,
} from '@fluxer/constants/src/SoverixOnboardingConstants';
import type {GuildAuditLogEntryResponse} from '@fluxer/schema/src/domains/guild/GuildAuditLogSchemas';

/** Rows for the onboarding changes of a GUILD_UPDATE entry. */
export function presentSoverixOnboarding(
	entry: GuildAuditLogEntryResponse,
): Array<{row: AuditLogDetailRow; summary: null}> {
	const changes: Array<{row: AuditLogDetailRow; summary: null}> = [];
	const add = (id: string, tone: AuditLogTone, key: OnboardingTextKey, values: AuditLogSentence['values'] = {}) =>
		changes.push({row: {id, tone, sentence: {descriptor: onboardingDescriptor(key), values}}, summary: null});
	const enabled = readBoolean(readChange(entry, KEYS.enabled)?.newValue);
	if (enabled !== null) add(KEYS.enabled, enabled ? 'add' : 'remove', enabled ? 'audit_on' : 'audit_off');
	const sections = readChange(entry, KEYS.sections);
	if (sections) {
		const names = (readString(sections.newValue) ?? '')
			.split(', ')
			.filter(isSoverixOnboardingSectionType)
			.map((type) => onboardingText(`section_${type}`));
		if (names.length === 0) add(KEYS.sections, 'remove', 'audit_sections_none');
		else add(KEYS.sections, 'neutral', 'audit_sections', {sections: {kind: 'text', value: names.join(', ')}});
	}
	for (const type of SOVERIX_ONBOARDING_SECTION_TYPES) {
		if (readChange(entry, KEYS[type])) add(KEYS[type], 'neutral', `audit_${type}`);
	}
	const image = readChange(entry, KEYS.image);
	if (image) {
		const uploaded = readString(image.newValue) !== null;
		add(KEYS.image, uploaded ? 'add' : 'remove', uploaded ? 'audit_image' : 'audit_image_removed');
	}
	return changes;
}
