// SPDX-License-Identifier: AGPL-3.0-or-later

import {type LinkableChannel, toEditorText, toStoredText} from '@app/features/soverix_automation/AutomationText';
import {
	SOVERIX_ONBOARDING_INTRO_MAX_LENGTH,
	SOVERIX_ONBOARDING_RULE_TEXT_MAX_LENGTH,
	type SoverixOnboardingSectionType,
} from '@fluxer/constants/src/SoverixOnboardingConstants';
import type {
	SoverixOnboardingSection,
	SoverixOnboardingSettingsResponse,
	SoverixOnboardingUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';

export interface RuleDraft {
	/** Only for React. */
	key: string;
	title: string;
	/** Editor text, with {#name} links. */
	text: string;
}

export interface ChannelDraft {
	/** Only for React. */
	key: string;
	channelId: string | null;
	text: string;
}

export interface SectionDraft {
	type: SoverixOnboardingSectionType;
	enabled: boolean;
	/** The introduction. The text is editor text. */
	title: string;
	text: string;
	rules: ReadonlyArray<RuleDraft>;
	/** null: every section. */
	roleSectionIds: ReadonlyArray<string> | null;
	channels: ReadonlyArray<ChannelDraft>;
}

export interface OnboardingDraft {
	enabled: boolean;
	sections: ReadonlyArray<SectionDraft>;
}

let nextKey = 0;
export const newRule = (): RuleDraft => ({key: `new-${nextKey++}`, title: '', text: ''});
export const newChannel = (): ChannelDraft => ({key: `new-${nextKey++}`, channelId: null, text: ''});

export function toOnboardingDraft(
	{enabled, sections}: SoverixOnboardingSettingsResponse,
	channels: ReadonlyArray<LinkableChannel>,
): OnboardingDraft {
	return {
		enabled,
		sections: sections.map((section) => ({
			type: section.type,
			enabled: section.enabled,
			title: section.title ?? '',
			text: toEditorText(section.text ?? '', channels),
			rules: (section.rules ?? []).map(({title, text}, index) => ({
				key: `saved-${index}`,
				title,
				text: toEditorText(text, channels),
			})),
			roleSectionIds: section.role_section_ids ?? null,
			channels: (section.channels ?? []).map(({channel_id: channelId, text}) => ({key: channelId, channelId, text})),
		})),
	};
}

/** What is stored of a section. Channels that are not chosen yet are left out. */
export function toStoredSection(
	{type, title, text, rules, roleSectionIds, channels}: SectionDraft,
	linkable: ReadonlyArray<LinkableChannel>,
): SoverixOnboardingSection {
	if (type === 'intro') return {type, title: title.trim(), text: toStoredText(text, linkable).text};
	if (type === 'rules') {
		return {
			type,
			rules: rules.map((rule) => ({title: rule.title.trim(), text: toStoredText(rule.text, linkable).text})),
		};
	}
	if (type === 'roles') return {type, role_section_ids: roleSectionIds && [...roleSectionIds]};
	return {
		type,
		channels: channels.flatMap((channel) =>
			channel.channelId === null ? [] : [{channel_id: channel.channelId, text: channel.text.trim()}],
		),
	};
}

export const toOnboardingUpdate = (
	draft: OnboardingDraft,
	linkable: ReadonlyArray<LinkableChannel>,
): SoverixOnboardingUpdateBody => ({
	enabled: draft.enabled,
	sections: draft.sections.map((section) => ({...toStoredSection(section, linkable), enabled: section.enabled})),
});

export const isSameOnboarding = (
	a: OnboardingDraft,
	b: OnboardingDraft,
	linkable: ReadonlyArray<LinkableChannel>,
): boolean =>
	JSON.stringify([toOnboardingUpdate(a, linkable), a.sections.map(({channels}) => channels.length)]) ===
	JSON.stringify([toOnboardingUpdate(b, linkable), b.sections.map(({channels}) => channels.length)]);

export type SectionProblem = 'errorIncomplete' | 'errorRulesEmpty';

/** What keeps the section from being saved. Channel links are longer when stored, so the lengths are checked again. */
export function findSectionProblem(
	section: SectionDraft,
	linkable: ReadonlyArray<LinkableChannel>,
): SectionProblem | null {
	const fits = (text: string, max: number) => {
		const stored = toStoredText(text, linkable);
		return stored.unknown === null && stored.text.length <= max;
	};
	if (section.type === 'intro' && !fits(section.text, SOVERIX_ONBOARDING_INTRO_MAX_LENGTH)) return 'errorIncomplete';
	if (section.type === 'rules') {
		if (section.enabled && section.rules.length === 0) return 'errorRulesEmpty';
		const complete = section.rules.every(
			({title, text}) => title.trim() !== '' && fits(text, SOVERIX_ONBOARDING_RULE_TEXT_MAX_LENGTH),
		);
		if (!complete) return 'errorIncomplete';
	}
	if (section.type === 'channels' && section.channels.some(({channelId}) => channelId === null)) {
		return 'errorIncomplete';
	}
	return null;
}

/** Moves the item at `index` by one place. */
export function moveItem<T>(items: ReadonlyArray<T>, index: number, step: -1 | 1): Array<T> {
	const next = [...items];
	const [item] = next.splice(index, 1);
	if (item !== undefined) next.splice(index + step, 0, item);
	return next;
}
