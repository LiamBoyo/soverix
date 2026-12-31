// SPDX-License-Identifier: AGPL-3.0-or-later

/** What new members of a community go through (Soverix onboarding). Shared by the API and the web client. */

/** In the order a new onboarding has them. */
export const SOVERIX_ONBOARDING_SECTION_TYPES = ['intro', 'rules', 'roles', 'channels'] as const;
export type SoverixOnboardingSectionType = (typeof SOVERIX_ONBOARDING_SECTION_TYPES)[number];

export const isSoverixOnboardingSectionType = (type: string): type is SoverixOnboardingSectionType =>
	(SOVERIX_ONBOARDING_SECTION_TYPES as ReadonlyArray<string>).includes(type);

export const SOVERIX_ONBOARDING_TITLE_MAX_LENGTH = 80;
export const SOVERIX_ONBOARDING_INTRO_MAX_LENGTH = 2000;
export const SOVERIX_ONBOARDING_MAX_RULES = 20;
export const SOVERIX_ONBOARDING_RULE_TITLE_MAX_LENGTH = 100;
export const SOVERIX_ONBOARDING_RULE_TEXT_MAX_LENGTH = 600;
export const SOVERIX_ONBOARDING_MAX_CHANNELS = 8;
export const SOVERIX_ONBOARDING_CHANNEL_TEXT_MAX_LENGTH = 120;
/** More than a community can have, so every one of them fits. */
export const SOVERIX_ONBOARDING_MAX_ROLE_SECTIONS = 100;

/** Whoever accepted the rules but left the rest is welcomed after this. */
export const SOVERIX_ONBOARDING_WELCOME_FALLBACK_MS = 24 * 60 * 60_000;

/** Sent to the sessions of a user when their onboarding in a community changed. */
export const SOVERIX_ONBOARDING_STATE_EVENT = 'SOVERIX_ONBOARDING_STATE';

/** Audit log change keys (action GUILD_UPDATE). */
export const SOVERIX_ONBOARDING_AUDIT_KEYS = {
	enabled: 'soverix_onboarding_enabled',
	/** The sections that are turned on, in their order. */
	sections: 'soverix_onboarding_sections',
	/** Only that they changed. */
	intro: 'soverix_onboarding_intro',
	rules: 'soverix_onboarding_rules',
	roles: 'soverix_onboarding_roles',
	channels: 'soverix_onboarding_channels',
	image: 'soverix_onboarding_image',
} as const;

export const SoverixOnboardingErrorCodes = {
	FEATURE_DISABLED: 'SOVERIX_ONBOARDING_DISABLED',
	/** The onboarding or the section is turned off. */
	NOT_AVAILABLE: 'SOVERIX_ONBOARDING_NOT_AVAILABLE',
	/** The member has to accept the rules of the community first. */
	RULES_REQUIRED: 'SOVERIX_RULES_REQUIRED',
	/** The rules changed since the member opened them. */
	RULES_CHANGED: 'SOVERIX_ONBOARDING_RULES_CHANGED',
	RULES_EMPTY: 'SOVERIX_ONBOARDING_RULES_EMPTY',
	ROLE_UNAVAILABLE: 'SOVERIX_ONBOARDING_ROLE_UNAVAILABLE',
	ROLE_LIMIT: 'SOVERIX_ONBOARDING_ROLE_LIMIT',
	CHANNEL_UNAVAILABLE: 'SOVERIX_ONBOARDING_CHANNEL_UNAVAILABLE',
	IMAGE_UNUSABLE: 'SOVERIX_ONBOARDING_IMAGE_UNUSABLE',
} as const;
