// SPDX-License-Identifier: AGPL-3.0-or-later

import {type LinkableChannel, toEditorText, toStoredText} from '@app/features/soverix_automation/AutomationText';
import {type HomePerson, type HomeTeamPerson, toHomePerson} from '@app/features/soverix_server_home/ServerHomePeople';
import {
	SOVERIX_HOME_NOTICE_MAX_LENGTH,
	type SoverixHomeBlockType,
	type SoverixHomeSite,
} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {
	findSoverixHomeLinkProblem,
	findSoverixHomeProfileProblem,
	isSoverixHomeEmail,
	type SoverixHomeLinkDraft,
} from '@fluxer/constants/src/SoverixServerHomeRules';
import type {
	SoverixHomeBlock,
	SoverixHomeSettingsResponse,
	SoverixHomeUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';

export interface HomeLinkDraft extends SoverixHomeLinkDraft {
	/** Only for React. */
	key: string;
}

export interface HomeTeamDraft {
	/** Only for React. */
	key: string;
	/** null: not saved yet. */
	entryId: string | null;
	/** null: cannot be shown. */
	person: HomePerson | null;
	title: string;
}

export interface HomeProfileDraft {
	/** Only for React. */
	key: string;
	site: SoverixHomeSite;
	url: string;
}

export interface HomeBlockDraft {
	type: SoverixHomeBlockType;
	enabled: boolean;
	/** Editor text of the notice, with {#name} links. */
	text: string;
	links: ReadonlyArray<HomeLinkDraft>;
	team: ReadonlyArray<HomeTeamDraft>;
	email: string;
	profiles: ReadonlyArray<HomeProfileDraft>;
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

export const newHomeProfile = (): HomeProfileDraft => ({key: `new-${nextKey++}`, site: 'website', url: ''});

export const newHomeTeamMember = (person: HomePerson): HomeTeamDraft => ({
	key: person.id,
	entryId: null,
	person,
	title: '',
});

/** The users of the team have to be in the store already. */
export function toHomeDraft(
	settings: SoverixHomeSettingsResponse,
	channels: ReadonlyArray<LinkableChannel>,
): HomeDraft {
	return {
		enabled: settings.enabled,
		openOnJoin: settings.open_on_join,
		baseRoleId: settings.base_role_id,
		blocks: settings.blocks.map(({type, enabled, text, links, team, email, profiles}) => ({
			type,
			enabled,
			email: email ?? '',
			profiles: (profiles ?? []).map(({site, url}, index) => ({key: `saved-${index}`, site, url})),
			text: toEditorText(text ?? '', channels),
			links: (links ?? []).map((link, index) => ({
				key: `saved-${index}`,
				kind: link.url === null ? 'channel' : 'url',
				label: link.label,
				url: link.url ?? '',
				channelId: link.channel_id,
			})),
			team: (team ?? []).map(({entry_id: entryId, title, member}) => ({
				key: entryId,
				entryId,
				person: member && toHomePerson(member),
				title,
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
		blocks: draft.blocks.map(({type, enabled, text, links, team, email, profiles}) => ({
			type,
			enabled,
			...(type === 'notice' && {text: toStoredText(text, channels).text}),
			...(type === 'links' && {links: links.map(toStoredLink)}),
			...(type === 'contact' && {
				email: email.trim() || null,
				profiles: profiles.map(({site, url}) => ({site, url: url.trim()})),
			}),
			...(type === 'team' && {
				team: team.map(({entryId, person, title}) => ({
					entry_id: entryId,
					user_id: entryId === null ? (person?.id ?? null) : null,
					title: title.trim(),
				})),
			}),
		})),
	};
}

export const isSameHome = (a: HomeDraft, b: HomeDraft, channels: ReadonlyArray<LinkableChannel>): boolean =>
	JSON.stringify(toHomeUpdate(a, channels)) === JSON.stringify(toHomeUpdate(b, channels));

/** Whether the block can be saved. A block that is turned off is saved too. */
export function isHomeBlockValid(block: HomeBlockDraft, channels: ReadonlyArray<LinkableChannel>): boolean {
	if (block.type === 'links') return block.links.every((link) => findSoverixHomeLinkProblem(link) === null);
	if (block.type === 'team') return block.team.every(({title}) => title.trim() !== '');
	if (block.type === 'contact') {
		const email = block.email.trim();
		return (
			(!email || isSoverixHomeEmail(email)) &&
			block.profiles.every(({site, url}) => findSoverixHomeProfileProblem(site, url) === null)
		);
	}
	if (block.type !== 'notice') return true;
	const {text, unknown} = toStoredText(block.text, channels);
	return unknown === null && text.length <= SOVERIX_HOME_NOTICE_MAX_LENGTH;
}

/** The people of the draft who can be shown. */
export const toPreviewTeam = (draft: HomeDraft): Array<HomeTeamPerson> =>
	draft.blocks.flatMap(({team}) => team.flatMap(({person, title}) => (person ? [{...person, title}] : [])));

/** The contact block as members would see it. Nothing in it: nobody has written anything yet. */
function toPreviewContact({type, email, profiles}: HomeBlockDraft): Array<SoverixHomeBlock> {
	const written = profiles.filter(({url}) => url.trim() !== '');
	if (!email.trim() && written.length === 0) return [{type}];
	const shownEmail = isSoverixHomeEmail(email.trim()) ? email.trim() : null;
	const shownProfiles = written
		.filter(({site, url}) => findSoverixHomeProfileProblem(site, url) === null)
		.map(({site, url}) => ({site, url: url.trim()}));
	return shownEmail || shownProfiles.length > 0 ? [{type, email: shownEmail, profiles: shownProfiles}] : [];
}

/** What members would see of the draft. A team or contact block that is still empty stays, for the sample. */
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
		if (type === 'team') return block.team.length === 0 || block.team.some(({person}) => person) ? [{type}] : [];
		if (type === 'contact') return toPreviewContact(block);
		if (type !== 'links') return [{type}];
		const links = block.links.filter((link) => findSoverixHomeLinkProblem(link) === null).map(toStoredLink);
		return links.length > 0 ? [{type, links}] : [];
	});
}
