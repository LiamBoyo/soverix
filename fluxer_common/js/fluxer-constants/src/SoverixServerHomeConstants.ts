// SPDX-License-Identifier: AGPL-3.0-or-later

/** The home page of a community (Soverix server home). Shared by the API and the web client. */

/** In the order a new page has them. */
export const SOVERIX_HOME_BLOCK_TYPES = ['hero', 'notice', 'ranking', 'newcomers', 'links', 'team'] as const;
export type SoverixHomeBlockType = (typeof SOVERIX_HOME_BLOCK_TYPES)[number];

export const isSoverixHomeBlockType = (type: string): type is SoverixHomeBlockType =>
	(SOVERIX_HOME_BLOCK_TYPES as ReadonlyArray<string>).includes(type);

/** Off on a new page too: they are empty until somebody fills them in. */
export const SOVERIX_HOME_OPTIONAL_BLOCKS: ReadonlySet<SoverixHomeBlockType> = new Set(['team']);

export const SOVERIX_HOME_NOTICE_MAX_LENGTH = 1000;
export const SOVERIX_HOME_MAX_LINKS = 8;
export const SOVERIX_HOME_LINK_LABEL_MAX_LENGTH = 60;
export const SOVERIX_HOME_LINK_URL_MAX_LENGTH = 500;

export const SOVERIX_HOME_MAX_TEAM = 12;
export const SOVERIX_HOME_TEAM_TITLE_MAX_LENGTH = 40;

/** Rolling, whole UTC days: today and the six days before. */
export const SOVERIX_HOME_DAYS = 7;
/** How many members the ranking block shows. The first three stand on the podium. */
export const SOVERIX_HOME_RANKING_SIZE = 10;
/** Below this place a member only learns that they are behind it. */
export const SOVERIX_HOME_RANKING_DEPTH = 50;
export const SOVERIX_HOME_NEWCOMERS_SIZE = 12;

/** The cover image of the page. The styles of the client use the same shapes. */
export const SOVERIX_HOME_COVER_WIDTH = 1920;
export const SOVERIX_HOME_COVER_HEIGHT = 480;
export const SOVERIX_HOME_COVER_MIN_WIDTH = 960;
export const SOVERIX_HOME_COVER_ASPECT = SOVERIX_HOME_COVER_WIDTH / SOVERIX_HOME_COVER_HEIGHT;
/** Narrow screens show the middle of the image. */
export const SOVERIX_HOME_COVER_PHONE_ASPECT = 3;
export const SOVERIX_HOME_COVER_MAX_BYTES = 8 * 1024 * 1024;
/** apng: an animated PNG. */
export const SOVERIX_HOME_COVER_FORMATS: ReadonlyArray<string> = ['png', 'apng', 'jpeg', 'webp', 'avif'];

/** Audit log change keys (action GUILD_UPDATE). */
export const SOVERIX_HOME_AUDIT_KEYS = {
	enabled: 'soverix_home_enabled',
	open_on_join: 'soverix_home_open_on_join',
	base_role_id: 'soverix_home_base_role_id',
	/** The blocks that are turned on, in their order. */
	blocks: 'soverix_home_blocks',
	notice: 'soverix_home_notice',
	links: 'soverix_home_links',
	/** Only that it changed: neither who nor what. */
	team: 'soverix_home_team',
	cover: 'soverix_home_cover',
} as const;

export const SoverixHomeErrorCodes = {
	FEATURE_DISABLED: 'SOVERIX_HOME_DISABLED',
	/** The page or the block is turned off, or there is no such block. */
	NOT_AVAILABLE: 'SOVERIX_HOME_NOT_AVAILABLE',
	ROLE_UNAVAILABLE: 'SOVERIX_HOME_ROLE_UNAVAILABLE',
	LINK_NOT_HTTPS: 'SOVERIX_HOME_LINK_NOT_HTTPS',
	CHANNEL_UNAVAILABLE: 'SOVERIX_HOME_CHANNEL_UNAVAILABLE',
	/** Not a member, a bot, or somebody who does not want to appear. It never says which. */
	TEAM_MEMBER_UNAVAILABLE: 'SOVERIX_HOME_TEAM_MEMBER_UNAVAILABLE',
	/** The title contains a reserved name. */
	TITLE_RESERVED: 'SOVERIX_HOME_TITLE_RESERVED',
	/** Wrong format, too large or too narrow. */
	COVER_UNUSABLE: 'SOVERIX_HOME_COVER_UNUSABLE',
} as const;
