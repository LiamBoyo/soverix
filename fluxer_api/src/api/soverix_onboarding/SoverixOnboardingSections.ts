// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID} from '@app/api/BrandedTypes';
import {
	soverixOnboardingRepository as onboarding,
	type SoverixOnboardingGuildRow,
} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';
import {
	isSoverixOnboardingSectionType,
	SOVERIX_ONBOARDING_SECTION_TYPES,
	type SoverixOnboardingSectionType,
} from '@fluxer/constants/src/SoverixOnboardingConstants';
import type {SoverixOnboardingSection} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';

/* The sections are one JSON list, in their order. As on the home page, an API keeps the kinds it does not know. */

export type SoverixOnboardingStoredSection = SoverixOnboardingSection & {enabled: boolean};

interface UnknownSection {
	type: string;
	enabled: boolean;
}

const isKnown = (section: SoverixOnboardingStoredSection | UnknownSection): section is SoverixOnboardingStoredSection =>
	isSoverixOnboardingSectionType(section.type);

function emptySection(type: SoverixOnboardingSectionType): SoverixOnboardingStoredSection {
	if (type === 'intro') return {type, enabled: false, title: '', text: ''};
	if (type === 'rules') return {type, enabled: false, rules: []};
	if (type === 'roles') return {type, enabled: false, role_section_ids: null};
	return {type, enabled: false, channels: []};
}

const readStored = (
	row: Pick<SoverixOnboardingGuildRow, 'sections'> | null,
): Array<SoverixOnboardingStoredSection | UnknownSection> => (row ? JSON.parse(row.sections) : []);

/** Every known section. The ones that were never saved are off, at the end. */
export function readSoverixOnboardingSections(
	row: Pick<SoverixOnboardingGuildRow, 'sections'> | null,
): Array<SoverixOnboardingStoredSection> {
	const stored = readStored(row).filter(isKnown);
	const missing = SOVERIX_ONBOARDING_SECTION_TYPES.filter((type) => !stored.some((section) => section.type === type));
	return [...stored.map((section) => ({...emptySection(section.type), ...section})), ...missing.map(emptySection)];
}

export function writeSoverixOnboardingSections(
	row: SoverixOnboardingGuildRow | null,
	sections: ReadonlyArray<SoverixOnboardingStoredSection>,
): string {
	return JSON.stringify([...sections, ...readStored(row).filter((section) => !isKnown(section))]);
}

/** Whether members have to accept rules. Without a single rule there is nothing to accept. */
export function hasSoverixRules(row: Pick<SoverixOnboardingGuildRow, 'enabled' | 'sections'> | null): boolean {
	if (!row?.enabled) return false;
	return readSoverixOnboardingSections(row).some(
		({type, enabled, rules}) => type === 'rules' && enabled && (rules?.length ?? 0) > 0,
	);
}

/** Whether new members go through anything. */
export function hasSoverixOnboarding(
	row: Pick<SoverixOnboardingGuildRow, 'enabled' | 'sections'> | null,
): row is SoverixOnboardingGuildRow {
	return row?.enabled === true && readSoverixOnboardingSections(row).some(({enabled}) => enabled);
}

/** null: nobody has to accept rules there now. For places that cannot use the cache of the API. */
export async function getSoverixRulesSince(guildId: GuildID): Promise<Date | null> {
	const row = await onboarding.getGuild(guildId);
	return row && hasSoverixRules(row) && (await onboarding.isEnabled()) ? row.rules_since : null;
}
