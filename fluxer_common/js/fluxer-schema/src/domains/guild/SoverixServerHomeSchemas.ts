// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SOVERIX_HOME_BLOCK_TYPES,
	SOVERIX_HOME_EMAIL_MAX_LENGTH,
	SOVERIX_HOME_LINK_LABEL_MAX_LENGTH,
	SOVERIX_HOME_LINK_URL_MAX_LENGTH,
	SOVERIX_HOME_MAX_LINKS,
	SOVERIX_HOME_MAX_PROFILES,
	SOVERIX_HOME_MAX_TEAM,
	SOVERIX_HOME_NOTICE_MAX_LENGTH,
	SOVERIX_HOME_SITES,
	SOVERIX_HOME_TEAM_TITLE_MAX_LENGTH,
	type SoverixHomeBlockType,
	type SoverixHomeSite,
} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {isSoverixHomeEmail} from '@fluxer/constants/src/SoverixServerHomeRules';
import type {UserPartialResponse} from '@fluxer/schema/src/domains/user/UserResponseSchemas';
import {createBase64ImageType} from '@fluxer/schema/src/primitives/FileValidators';
import {SnowflakeType} from '@fluxer/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

/** Leads to a page or to a channel of the community, never both. */
const LinkRequest = z
	.object({
		label: z.string().trim().min(1).max(SOVERIX_HOME_LINK_LABEL_MAX_LENGTH),
		url: z.string().trim().min(1).max(SOVERIX_HOME_LINK_URL_MAX_LENGTH).nullable(),
		channel_id: SnowflakeType.nullable(),
	})
	.refine((link) => (link.url === null) !== (link.channel_id === null), {message: 'Set either url or channel_id'});

/** A member who is in the team already goes by `entry_id`, a new one by `user_id`. */
const TeamMemberRequest = z
	.object({
		entry_id: z.string().max(64).nullable(),
		user_id: SnowflakeType.nullable(),
		title: z.string().trim().min(1).max(SOVERIX_HOME_TEAM_TITLE_MAX_LENGTH),
	})
	.refine((member) => (member.entry_id === null) !== (member.user_id === null), {
		message: 'Set either entry_id or user_id',
	});
export type SoverixHomeTeamMemberRequest = z.infer<typeof TeamMemberRequest>;

const BlockRequest = z.object({
	type: z.enum(SOVERIX_HOME_BLOCK_TYPES),
	enabled: z.boolean(),
	/** Only the notice has a text. Missing: it stays as it is. */
	text: z.string().trim().max(SOVERIX_HOME_NOTICE_MAX_LENGTH).optional(),
	/** Only the links block has links. Missing: they stay as they are. */
	links: z.array(LinkRequest).max(SOVERIX_HOME_MAX_LINKS).optional(),
	/** Only the team block has a team. Missing: it stays as it is. */
	team: z.array(TeamMemberRequest).max(SOVERIX_HOME_MAX_TEAM).optional(),
	/** Only the contact block has an address and profiles. Missing: they stay as they are. null: no address. */
	email: z.string().trim().max(SOVERIX_HOME_EMAIL_MAX_LENGTH).refine(isSoverixHomeEmail).nullable().optional(),
	profiles: z
		.array(
			z.object({
				site: z.enum(SOVERIX_HOME_SITES),
				url: z.string().trim().min(1).max(SOVERIX_HOME_LINK_URL_MAX_LENGTH),
			}),
		)
		.max(SOVERIX_HOME_MAX_PROFILES)
		.optional(),
});

/** A missing field stays as it is. */
export const SoverixHomeUpdateRequest = z.object({
	enabled: z.boolean().optional(),
	open_on_join: z.boolean().optional(),
	/** null: everybody. */
	base_role_id: SnowflakeType.nullable().optional(),
	/** In the order of the page. A block that is not in the list keeps its settings. */
	blocks: z
		.array(BlockRequest)
		.max(SOVERIX_HOME_BLOCK_TYPES.length)
		.refine((blocks) => new Set(blocks.map(({type}) => type)).size === blocks.length, {message: 'Duplicate block'})
		.optional(),
});
export type SoverixHomeUpdateRequest = z.infer<typeof SoverixHomeUpdateRequest>;
/** What a client sends: snowflakes as strings. */
export type SoverixHomeUpdateBody = z.input<typeof SoverixHomeUpdateRequest>;

export const SoverixHomeCoverRequest = z.object({image: createBase64ImageType()});

export const SoverixHomeBlockParam = z.object({guild_id: SnowflakeType, type: z.enum(['ranking', 'newcomers'])});

/** The choice of a user for every community. */
export const SoverixHomePrivacyRequest = z.object({shown: z.boolean()});

export interface SoverixHomePrivacyResponse {
	/** Whether the home pages of communities may name the user. */
	shown: boolean;
	/** Communities whose team the user left. They cannot add the user again. */
	left_teams: Array<{guild_id: string; name: string}>;
}

export interface SoverixHomeLink {
	label: string;
	url: string | null;
	channel_id: string | null;
}

export interface SoverixHomeBlock {
	type: SoverixHomeBlockType;
	/** Only in the notice block. */
	text?: string;
	/** Only in the links block. */
	links?: Array<SoverixHomeLink>;
	/** Only in the team block. */
	team?: Array<SoverixHomeTeamMember>;
	/** Only in the contact block. */
	email?: string | null;
	profiles?: Array<SoverixHomeProfile>;
}

/** The address belongs to the site, except where everybody can have their own domain. */
export interface SoverixHomeProfile {
	site: SoverixHomeSite;
	url: string;
}

export interface SoverixHomeTeamMember {
	entry_id: string;
	title: string;
	/** null: cannot be shown. Only the settings have such entries, and nothing tells why. */
	member: SoverixHomeMember | null;
}

/** An image only for this page. It is stored like a banner: banners/<id>/<hash>. */
export interface SoverixHomeCover {
	id: string;
	/** Starts with a_ when the image is animated. */
	hash: string;
}

/** What a member sees. The ranking and the newcomers are asked for on their own. */
export interface SoverixHomeResponse {
	enabled: boolean;
	/** Whoever has just joined starts here once, with every invite. The page then leads on to the channel of the invite. */
	open_on_join: boolean;
	blocks: Array<SoverixHomeBlock>;
	/** null: the banner of the community. */
	cover: SoverixHomeCover | null;
}

export interface SoverixHomeMember {
	user: UserPartialResponse;
	nick: string | null;
}

export interface SoverixHomeRankingEntry extends SoverixHomeMember {
	rank: number;
	/** Length of the bar in percent of the first one, in steps of five. The points are never sent. */
	share: number;
}

export interface SoverixHomeOwnRank {
	/** null: behind the last place that is counted (SOVERIX_HOME_RANKING_DEPTH). */
	rank: number | null;
	/** The member hides on the leaderboard: only they learn this place, nobody else sees them. */
	hidden: boolean;
}

/**
 * locked: the viewer lacks the base role.
 * gathering: not enough activity yet. It never says how much is missing, or whether somebody hides.
 */
export type SoverixHomeRankingResponse =
	| {state: 'locked' | 'gathering'}
	| {
			state: 'ready';
			entries: Array<SoverixHomeRankingEntry>;
			/** null: the viewer was not active this week. */
			own: SoverixHomeOwnRank | null;
			/** The viewer turned off appearing on home pages: their activity is not counted. */
			own_off?: true;
	  };

export interface SoverixHomeNewcomer extends SoverixHomeMember {
	joined_at: string;
}

export type SoverixHomeNewcomersResponse = {state: 'locked'} | {state: 'ready'; members: Array<SoverixHomeNewcomer>};

/** `suggested_role_id`: a role that opens more, the id of the community for @everyone, null when there is none. */
export type SoverixHomeWarning =
	/** The base role is gone: nothing is counted and nobody sees a name. */
	| {code: 'base_role_missing'; suggested_role_id: string | null}
	/** With the base role nobody can write anywhere (or only in one channel): the ranking stays empty. */
	| {code: 'base_role_no_channels' | 'base_role_few_channels'; suggested_role_id: string | null}
	/** LevelUP is not on, so there is no ranking. */
	| {code: 'levels_off'}
	| {code: 'link_missing' | 'link_hidden'; channel_id: string}
	/** The text was forbidden on the instance after it was saved. Members do not see it. */
	| {code: 'content_blocked'; type: 'notice' | 'links' | 'team' | 'contact'};

export interface SoverixHomeSettingsResponse {
	enabled: boolean;
	open_on_join: boolean;
	base_role_id: string | null;
	/** Every block, in the order of the page. */
	blocks: Array<SoverixHomeBlock & {enabled: boolean}>;
	cover: SoverixHomeCover | null;
	warnings: Array<SoverixHomeWarning>;
}
