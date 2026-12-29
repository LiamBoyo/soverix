// SPDX-License-Identifier: AGPL-3.0-or-later

import {type LinkableChannel, toEditorText, toStoredText} from '@app/features/soverix_automation/AutomationText';
import {
	SOVERIX_HOME_NOTICE_MAX_LENGTH,
	type SoverixHomeBlockType,
} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {findSoverixHomeLinkProblem, type SoverixHomeLinkDraft} from '@fluxer/constants/src/SoverixServerHomeRules';
import type {
	SoverixHomeBlock,
	SoverixHomeSettingsResponse,
	SoverixHomeUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';

export interface HomeLinkDraft extends SoverixHomeLinkDraft {
	/** Only for React. */
	key: string;
}

export interface HomeBlockDraft {
	type: SoverixHomeBlockType;
	enabled: boolean;
	/** Editor text of the notice, with {#name} links. */
	text: string;
	links: ReadonlyArray<HomeLinkDraft>;
}

export interface HomeDraft {
	enabled: boolean;
	openOnJoin: boolean;
	/** null: everybody. */
	baseRoleId: string | null;
	blocks: ReadonlyArray<HomeBlockDraft>;
}

let nextKey = 0;
export const newHomeLink = (): HomeLinkDraft => ({
	key: `new-${nextKey++}`,
	kind: 'url',
	label: '',
	url: '',
	channelId: null,
});

export function toHomeDraft(
	settings: SoverixHomeSettingsResponse,
	channels: ReadonlyArray<LinkableChannel>,
): HomeDraft {
	return {
		enabled: settings.enabled,
		openOnJoin: settings.open_on_join,
		baseRoleId: settings.base_role_id,
		blocks: settings.blocks.map(({type, enabled, text, links}) => ({
			type,
			enabled,
			text: toEditorText(text ?? '', channels),
			links: (links ?? []).map((link, index) => ({
				key: `saved-${index}`,
				kind: link.url === null ? 'channel' : 'url',
				label: link.label,
				url: link.url ?? '',
				channelId: link.channel_id,
			})),
		})),
	};
}

const toStoredLink = ({kind, label, url, channelId}: HomeLinkDraft) => ({
	label: label.trim(),
	url: kind === 'url' ? url.trim() : null,
	channel_id: kind === 'channel' ? channelId : null,
});

export function toHomeUpdate(draft: HomeDraft, channels: ReadonlyArray<LinkableChannel>): SoverixHomeUpdateBody {
	return {
		enabled: draft.enabled,
		open_on_join: draft.openOnJoin,
		base_role_id: draft.baseRoleId,
		blocks: draft.blocks.map(({type, enabled, text, links}) => ({
			type,
			enabled,
			...(type === 'notice' && {text: toStoredText(text, channels).text}),
			...(type === 'links' && {links: links.map(toStoredLink)}),
		})),
	};
}

export const isSameHome = (a: HomeDraft, b: HomeDraft, channels: ReadonlyArray<LinkableChannel>): boolean =>
	JSON.stringify(toHomeUpdate(a, channels)) === JSON.stringify(toHomeUpdate(b, channels));

/** Whether the block can be saved. A block that is turned off is saved too. */
export function isHomeBlockValid(block: HomeBlockDraft, channels: ReadonlyArray<LinkableChannel>): boolean {
	if (block.type === 'links') return block.links.every((link) => findSoverixHomeLinkProblem(link) === null);
	if (block.type !== 'notice') return true;
	const {text, unknown} = toStoredText(block.text, channels);
	return unknown === null && text.length <= SOVERIX_HOME_NOTICE_MAX_LENGTH;
}

/** What members would see of the draft. */
export function toPreviewBlocks(
	draft: HomeDraft,
	channels: ReadonlyArray<LinkableChannel>,
	rankingOffered: boolean,
): Array<SoverixHomeBlock> {
	return draft.blocks.flatMap((block): Array<SoverixHomeBlock> => {
		const {type} = block;
		if (!block.enabled || (type === 'ranking' && !rankingOffered)) return [];
		if (type === 'notice') {
			const {text} = toStoredText(block.text, channels);
			return text ? [{type, text}] : [];
		}
		if (type !== 'links') return [{type}];
		const links = block.links.filter((link) => findSoverixHomeLinkProblem(link) === null).map(toStoredLink);
		return links.length > 0 ? [{type, links}] : [];
	});
}
