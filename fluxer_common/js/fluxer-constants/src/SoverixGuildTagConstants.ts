// SPDX-License-Identifier: AGPL-3.0-or-later

/** Soverix guild tags (Discord-like server tags). Shared by the API and the web client. */

export const SOVERIX_GUILD_TAG_MIN_LENGTH = 2;
export const SOVERIX_GUILD_TAG_MAX_LENGTH = 4;
export const SOVERIX_GUILD_TAG_PATTERN = /^[A-Z0-9]{2,4}$/;
export const SOVERIX_GUILD_TAG_MAX_COLOR = 0xffffff;
export const SOVERIX_GUILD_TAG_DEFAULT_COLOR = 0x5b7cfa;
export const SOVERIX_GUILD_TAG_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/** Never remove or rename a key: stored tags refer to it. */
export const SOVERIX_GUILD_TAG_BADGES = [
	'star',
	'heart',
	'crown',
	'shield',
	'sword',
	'flame',
	'lightning',
	'leaf',
	'moon',
	'sun',
	'snowflake',
	'drop',
	'diamond',
	'skull',
	'ghost',
	'rocket',
	'game',
	'music',
	'paw',
	'planet',
] as const;

export type SoverixGuildTagBadge = (typeof SOVERIX_GUILD_TAG_BADGES)[number];

export const SoverixGuildTagErrorCodes = {
	FEATURE_DISABLED: 'SOVERIX_GUILD_TAGS_DISABLED',
	BLOCKED: 'SOVERIX_GUILD_TAG_BLOCKED',
	COOLDOWN: 'SOVERIX_GUILD_TAG_COOLDOWN',
	STAFF_DISABLED: 'SOVERIX_GUILD_TAG_STAFF_DISABLED',
	UNAVAILABLE: 'SOVERIX_GUILD_TAG_UNAVAILABLE',
	ALREADY_GIVEN: 'SOVERIX_GUILD_TAG_ALREADY_GIVEN',
} as const;

export function isSoverixGuildTagBadge(value: unknown): value is SoverixGuildTagBadge {
	return typeof value === 'string' && (SOVERIX_GUILD_TAG_BADGES as ReadonlyArray<string>).includes(value);
}
