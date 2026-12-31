// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SOVERIX_ONBOARDING_CHANNEL_TEXT_MAX_LENGTH,
	SOVERIX_ONBOARDING_INTRO_MAX_LENGTH,
	SOVERIX_ONBOARDING_MAX_CHANNELS,
	SOVERIX_ONBOARDING_MAX_ROLE_SECTIONS,
	SOVERIX_ONBOARDING_MAX_RULES,
	SOVERIX_ONBOARDING_RULE_TEXT_MAX_LENGTH,
	SOVERIX_ONBOARDING_RULE_TITLE_MAX_LENGTH,
	SOVERIX_ONBOARDING_SECTION_TYPES,
	SOVERIX_ONBOARDING_TITLE_MAX_LENGTH,
	type SoverixOnboardingSectionType,
} from '@fluxer/constants/src/SoverixOnboardingConstants';
import {createBase64ImageType} from '@fluxer/schema/src/primitives/FileValidators';
import {SnowflakeType} from '@fluxer/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

/** The validator of the API turns an empty text into null before it gets here. */
const text = (max: number) =>
	z
		.string()
		.trim()
		.max(max)
		.nullable()
		.transform((value) => value ?? '');

/** A missing field stays as it is. */
const SectionRequest = z.object({
	type: z.enum(SOVERIX_ONBOARDING_SECTION_TYPES),
	enabled: z.boolean(),
	/** Only the introduction has a title and a text. */
	title: text(SOVERIX_ONBOARDING_TITLE_MAX_LENGTH).optional(),
	text: text(SOVERIX_ONBOARDING_INTRO_MAX_LENGTH).optional(),
	/** Only the rules section has rules. */
	rules: z
		.array(
			z.object({
				title: z.string().trim().min(1).max(SOVERIX_ONBOARDING_RULE_TITLE_MAX_LENGTH),
				text: text(SOVERIX_ONBOARDING_RULE_TEXT_MAX_LENGTH),
			}),
		)
		.max(SOVERIX_ONBOARDING_MAX_RULES)
		.optional(),
	/** Only the roles section: which self-assignable role sections it shows. null: every one. */
	role_section_ids: z.array(SnowflakeType).max(SOVERIX_ONBOARDING_MAX_ROLE_SECTIONS).nullable().optional(),
	/** Only the channels section has channels. */
	channels: z
		.array(
			z.object({
				channel_id: SnowflakeType,
				text: text(SOVERIX_ONBOARDING_CHANNEL_TEXT_MAX_LENGTH),
			}),
		)
		.max(SOVERIX_ONBOARDING_MAX_CHANNELS)
		.refine((channels) => new Set(channels.map((channel) => channel.channel_id)).size === channels.length, {
			message: 'Duplicate channel',
		})
		.optional(),
});

export const SoverixOnboardingUpdateRequest = z.object({
	enabled: z.boolean().optional(),
	/** In their order. A section that is not in the list keeps its settings. */
	sections: z
		.array(SectionRequest)
		.max(SOVERIX_ONBOARDING_SECTION_TYPES.length)
		.refine((sections) => new Set(sections.map(({type}) => type)).size === sections.length, {
			message: 'Duplicate section',
		})
		.optional(),
});
export type SoverixOnboardingUpdateRequest = z.infer<typeof SoverixOnboardingUpdateRequest>;
/** What a client sends: snowflakes as strings. */
export type SoverixOnboardingUpdateBody = z.input<typeof SoverixOnboardingUpdateRequest>;

export const SoverixOnboardingImageRequest = z.object({image: createBase64ImageType()});

/** Where the member is, so that they go on there later or on another device. */
export const SoverixOnboardingProgressRequest = z.object({
	step: z.enum(SOVERIX_ONBOARDING_SECTION_TYPES).optional(),
	/** Where the invite leads: the channel that opens at the end. */
	channel_id: SnowflakeType.nullable().optional(),
});
export type SoverixOnboardingProgressBody = z.input<typeof SoverixOnboardingProgressRequest>;

/** `version`: of the rules the member has read. */
export const SoverixOnboardingAcceptRequest = z.object({version: z.number().int().min(1)});

export const SoverixOnboardingRoleParam = z.object({guild_id: SnowflakeType, role_id: SnowflakeType});

export interface SoverixOnboardingRule {
	title: string;
	text: string;
}

export interface SoverixOnboardingChannel {
	channel_id: string;
	text: string;
}

export interface SoverixOnboardingSection {
	type: SoverixOnboardingSectionType;
	/** Only in the introduction. */
	title?: string;
	text?: string;
	/** Only in the rules section. */
	rules?: Array<SoverixOnboardingRule>;
	/** Only in the roles section. Members always get a list, null (every one) is only in the settings. */
	role_section_ids?: Array<string> | null;
	/** Only in the channels section. */
	channels?: Array<SoverixOnboardingChannel>;
}

/** Stored like a banner: banners/<id>/<hash>. */
export interface SoverixOnboardingImage {
	id: string;
	/** Starts with a_ when the image is animated. */
	hash: string;
}

/** Only members who joined while the onboarding was on have one. */
export interface SoverixOnboardingState {
	finished: boolean;
	/** Until they accept the rules they cannot write, react or join voice. */
	rules_pending: boolean;
	/** ISO date, or null. */
	rules_accepted_at: string | null;
	step: SoverixOnboardingSectionType | null;
	channel_id: string | null;
	/** Roles they picked and get as soon as their account passes the verification level of the community. */
	waiting_role_ids: Array<string>;
}

/** What a member sees. Sections they can see nothing in are left out. */
export interface SoverixOnboardingResponse {
	enabled: boolean;
	sections: Array<SoverixOnboardingSection>;
	image: SoverixOnboardingImage | null;
	rules_version: number;
	state: SoverixOnboardingState | null;
}

/** Every community of the user with an onboarding. */
export interface SoverixOnboardingListResponse {
	guilds: Array<{
		guild_id: string;
		/** Whether there are rules to read or roles to pick later on. */
		has_rules: boolean;
		has_roles: boolean;
		state: SoverixOnboardingState | null;
	}>;
}

export interface SoverixOnboardingStateEvent {
	guild_id: string;
	state: SoverixOnboardingState | null;
}

/** 'waiting': the member gets it later, see `waiting_role_ids`. */
export interface SoverixOnboardingRoleResponse {
	result: 'given' | 'waiting' | 'removed';
	state: SoverixOnboardingState | null;
}

export type SoverixOnboardingWarning =
	/** Nothing to accept: nobody is held back. */
	| {code: 'rules_empty'}
	/** Self-assignable roles are turned off on the instance or in the community, or there are none. */
	| {code: 'roles_off' | 'roles_empty'}
	| {code: 'channel_missing' | 'channel_hidden'; channel_id: string}
	/** The text was forbidden on the instance after it was saved. Members do not see it. */
	| {code: 'content_blocked'; type: SoverixOnboardingSectionType};

export interface SoverixOnboardingSettingsResponse {
	enabled: boolean;
	/** Every section, in their order. */
	sections: Array<SoverixOnboardingSection & {enabled: boolean}>;
	image: SoverixOnboardingImage | null;
	rules_version: number;
	warnings: Array<SoverixOnboardingWarning>;
}
