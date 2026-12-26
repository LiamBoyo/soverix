// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Soverix message protection (spam and links), a part of the community automation. Shared by the API and the web
 * client. The actions, the timeout lengths and the warnings are those of the word filter.
 */

/**
 * flood: many messages of one member in the whole community. repeat: the same text again and again. mentions: many
 * members or roles in one message. invites: links to other communities. pages: links to other sites.
 */
export const SOVERIX_PROTECTION_SPAM_RULES = ['flood', 'repeat', 'mentions'] as const;
export const SOVERIX_PROTECTION_LINK_RULES = ['invites', 'pages'] as const;
export const SOVERIX_PROTECTION_RULES = [...SOVERIX_PROTECTION_SPAM_RULES, ...SOVERIX_PROTECTION_LINK_RULES] as const;
export type SoverixProtectionRule = (typeof SOVERIX_PROTECTION_RULES)[number];

/** blocklist: every site but the listed ones. allowlist: only the listed ones. */
export const SOVERIX_PROTECTION_PAGE_MODES = ['blocklist', 'allowlist'] as const;
export type SoverixProtectionPageMode = (typeof SOVERIX_PROTECTION_PAGE_MODES)[number];

export const SOVERIX_PROTECTION_INVITE_PLATFORMS = ['soverix', 'fluxer', 'discord'] as const;
export type SoverixProtectionInvitePlatform = (typeof SOVERIX_PROTECTION_INVITE_PLATFORMS)[number];

/** The numbers of the spam rules: smallest, largest and default value. */
export const SOVERIX_PROTECTION_BOUNDS = {
	/** The message that reaches this number is the first one to be stopped. */
	flood_messages: {min: 3, max: 50, default: 7},
	flood_seconds: {min: 2, max: 60, default: 5},
	repeat_count: {min: 2, max: 20, default: 3},
	/** Not longer than a nonce lives in upstream (5 minutes): a reused nonce would hide a repetition. */
	repeat_seconds: {min: 10, max: 300, default: 60},
	/** A shorter text is never a repetition. */
	repeat_min_length: {min: 1, max: 100, default: 10},
	/** One more than this is too many. */
	mentions_max: {min: 1, max: 50, default: 6},
} as const;
export type SoverixProtectionNumber = keyof typeof SOVERIX_PROTECTION_BOUNDS;

/** For each of the two site lists. */
export const SOVERIX_PROTECTION_MAX_DOMAINS = 200;
export const SOVERIX_PROTECTION_MAX_PARTNERS = 50;
/** What is typed for a site or a partner may be a whole link. */
export const SOVERIX_PROTECTION_ENTRY_MAX_LENGTH = 300;
export const SOVERIX_PROTECTION_TEST_MAX_LENGTH = 4000;

/** In this time one wave of messages is one warning, and one entry in the log. */
export const SOVERIX_PROTECTION_WAVE_SECONDS = 60;

/** Sites that the allowlist mode never stops, with their subdomains: Soverix itself and the built-in GIF search. */
export const SOVERIX_PROTECTION_ALWAYS_ALLOWED: ReadonlyArray<string> = [
	'soverix.chat',
	'soverix.gg',
	'soverix.gift',
	'klipy.com',
];

export const SoverixProtectionErrorCodes = {
	/** The message was not sent or edited. `rule` in the data says why. */
	BLOCKED: 'SOVERIX_PROTECTION_BLOCKED',
	FEATURE_DISABLED: 'SOVERIX_PROTECTION_DISABLED',
	DOMAIN_INVALID: 'SOVERIX_PROTECTION_DOMAIN_INVALID',
	PARTNER_INVALID: 'SOVERIX_PROTECTION_PARTNER_INVALID',
	TOO_MANY: 'SOVERIX_PROTECTION_TOO_MANY',
} as const;

/** Audit log change keys (action GUILD_UPDATE). */
export const SOVERIX_PROTECTION_AUDIT_KEYS = {
	enabled: 'soverix_protection_enabled',
	log_channel_id: 'soverix_protection_log_channel_id',
	timeout_minutes: 'soverix_protection_timeout_minutes',
	exempt_moderators: 'soverix_protection_exempt_moderators',
	exempt_role_ids: 'soverix_protection_exempt_role_ids',
	exempt_channel_ids: 'soverix_protection_exempt_channel_ids',
	/** `on warn 7/5`, `on block 3/60/10`, `off block 6`. */
	flood: 'soverix_protection_flood',
	repeat: 'soverix_protection_repeat',
	mentions: 'soverix_protection_mentions',
	/** `on block`. */
	invites: 'soverix_protection_invites',
	/** `on block allowlist`. */
	pages: 'soverix_protection_pages',
	/** The entries that were added or removed: `+ example.com, - example.org`. */
	blocked: 'soverix_protection_blocked',
	allowed: 'soverix_protection_allowed',
	partners: 'soverix_protection_partners',
} as const;
