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

export type SoverixBuiltInBadge = (typeof SOVERIX_GUILD_TAG_BADGES)[number];

/**
 * An uploaded pixel icon: `px:<image id>:<image hash>`. The key holds all it takes to build the image URL, so a tag
 * shows without looking up the icon. Each color variant of an icon has its own image, and so its own key.
 */
export type SoverixPixelBadge = `px:${string}`;
export type SoverixGuildTagBadge = SoverixBuiltInBadge | SoverixPixelBadge;

const PIXEL_BADGE_PATTERN = /^px:(\d{1,20}):([0-9a-f]{8})$/;
export const SOVERIX_PIXEL_ICON_MAX_BYTES = 128 * 1024;
export const SOVERIX_PIXEL_ICON_MAX_SIZE = 512;
export const SOVERIX_PIXEL_ICON_MAX_NAME_LENGTH = 48;
export const SOVERIX_PIXEL_ICONS_PER_UPLOAD = 50;
export const SOVERIX_PIXEL_ICONS_MAX = 2000;
export const SOVERIX_PIXEL_ICON_VARIANTS_MAX = 24;
export const SOVERIX_PIXEL_ICON_CATEGORIES_MAX = 50;

export const SoverixGuildTagErrorCodes = {
	FEATURE_DISABLED: 'SOVERIX_GUILD_TAGS_DISABLED',
	BLOCKED: 'SOVERIX_GUILD_TAG_BLOCKED',
	COOLDOWN: 'SOVERIX_GUILD_TAG_COOLDOWN',
	STAFF_DISABLED: 'SOVERIX_GUILD_TAG_STAFF_DISABLED',
	UNAVAILABLE: 'SOVERIX_GUILD_TAG_UNAVAILABLE',
	ALREADY_GIVEN: 'SOVERIX_GUILD_TAG_ALREADY_GIVEN',
	ICON_UNAVAILABLE: 'SOVERIX_GUILD_TAG_ICON_UNAVAILABLE',
	ICON_CATEGORY_IN_USE: 'SOVERIX_GUILD_TAG_ICON_CATEGORY_IN_USE',
	ICON_LIMIT: 'SOVERIX_GUILD_TAG_ICON_LIMIT',
} as const;

export function isSoverixBuiltInBadge(value: unknown): value is SoverixBuiltInBadge {
	return typeof value === 'string' && (SOVERIX_GUILD_TAG_BADGES as ReadonlyArray<string>).includes(value);
}

export function isSoverixPixelBadge(value: unknown): value is SoverixPixelBadge {
	return typeof value === 'string' && PIXEL_BADGE_PATTERN.test(value);
}

export function isSoverixGuildTagBadge(value: unknown): value is SoverixGuildTagBadge {
	return isSoverixBuiltInBadge(value) || isSoverixPixelBadge(value);
}

export const soverixPixelBadge = (imageId: string, hash: string): SoverixPixelBadge => `px:${imageId}:${hash}`;

/** Path of the image on the media proxy, or null for a built-in badge. PNG, because WebP output is lossy there. */
export function soverixPixelBadgePath(badge: string): string | null {
	const match = PIXEL_BADGE_PATTERN.exec(badge);
	return match ? `custom-badges/${match[1]}/${match[2]}.png` : null;
}
