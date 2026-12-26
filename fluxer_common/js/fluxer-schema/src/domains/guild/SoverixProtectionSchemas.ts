// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SOVERIX_PROTECTION_BOUNDS,
	SOVERIX_PROTECTION_ENTRY_MAX_LENGTH,
	SOVERIX_PROTECTION_MAX_DOMAINS,
	SOVERIX_PROTECTION_MAX_PARTNERS,
	SOVERIX_PROTECTION_PAGE_MODES,
	SOVERIX_PROTECTION_TEST_MAX_LENGTH,
	type SoverixProtectionInvitePlatform,
	type SoverixProtectionNumber,
} from '@fluxer/constants/src/SoverixProtectionConstants';
import {
	SOVERIX_WORD_FILTER_ACTIONS,
	SOVERIX_WORD_FILTER_MAX_EXEMPT,
	SOVERIX_WORD_FILTER_TIMEOUT_MAX_MINUTES,
	type SoverixWordFilterAction,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {SoverixWordFilterEscalation} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {SnowflakeType} from '@fluxer/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

const within = (key: SoverixProtectionNumber) =>
	z.number().int().min(SOVERIX_PROTECTION_BOUNDS[key].min).max(SOVERIX_PROTECTION_BOUNDS[key].max);
const RULE = {enabled: z.boolean(), action: z.enum(SOVERIX_WORD_FILTER_ACTIONS)};

const Flood = z.object({...RULE, messages: within('flood_messages'), seconds: within('flood_seconds')});
const Repeat = z.object({
	...RULE,
	count: within('repeat_count'),
	seconds: within('repeat_seconds'),
	min_length: within('repeat_min_length'),
});
const Mentions = z.object({...RULE, max: within('mentions_max')});
const Invites = z.object(RULE);
const Pages = z.object({...RULE, mode: z.enum(SOVERIX_PROTECTION_PAGE_MODES)});

/**
 * Only the differences, for the reason given at SoverixWordFilterUpdateRequest: a site that the instance banned later
 * must never be needed to save something else.
 */
const listChange = (max: number) =>
	z.object({
		add: z.array(z.string().trim().min(1).max(SOVERIX_PROTECTION_ENTRY_MAX_LENGTH)).max(max),
		remove: z.array(z.string().regex(/^[a-z0-9]{1,16}$/u)).max(max),
	});

export const SoverixProtectionUpdateRequest = z.object({
	enabled: z.boolean(),
	log_channel_id: SnowflakeType.nullable(),
	timeout_minutes: z.number().int().min(1).max(SOVERIX_WORD_FILTER_TIMEOUT_MAX_MINUTES),
	exempt_moderators: z.boolean(),
	exempt_role_ids: z.array(SnowflakeType).max(SOVERIX_WORD_FILTER_MAX_EXEMPT),
	exempt_channel_ids: z.array(SnowflakeType).max(SOVERIX_WORD_FILTER_MAX_EXEMPT),
	flood: Flood,
	repeat: Repeat,
	mentions: Mentions,
	invites: Invites,
	pages: Pages,
	/** Sites: a domain or a link. */
	blocked: listChange(SOVERIX_PROTECTION_MAX_DOMAINS),
	allowed: listChange(SOVERIX_PROTECTION_MAX_DOMAINS),
	/** Partner communities: an invite link. */
	partners: listChange(SOVERIX_PROTECTION_MAX_PARTNERS),
});
export type SoverixProtectionUpdateRequest = z.infer<typeof SoverixProtectionUpdateRequest>;
export type SoverixProtectionUpdateBody = z.input<typeof SoverixProtectionUpdateRequest>;

/** Checks the links of a text against the unsaved settings. Nothing is stored or sent. */
export const SoverixProtectionTestRequest = z.object({
	text: z.string().max(SOVERIX_PROTECTION_TEST_MAX_LENGTH),
	settings: SoverixProtectionUpdateRequest,
});
export type SoverixProtectionTestRequest = z.infer<typeof SoverixProtectionTestRequest>;
export type SoverixProtectionTestBody = z.input<typeof SoverixProtectionTestRequest>;

export interface SoverixProtectionDomain {
	id: string;
	/** In ASCII (punycode), as it is compared. */
	domain: string;
}

/**
 * A Soverix community is known by its id, so every invite of it passes. Another platform is never asked: there only
 * this one invite passes.
 */
export interface SoverixProtectionPartner {
	id: string;
	platform: SoverixProtectionInvitePlatform;
	/** The id of the Soverix community, or the invite code. */
	value: string;
}

export interface SoverixProtectionSettings {
	enabled: boolean;
	log_channel_id: string | null;
	/** For every rule whose action is a timeout. */
	timeout_minutes: number;
	exempt_moderators: boolean;
	exempt_role_ids: Array<string>;
	exempt_channel_ids: Array<string>;
	flood: z.infer<typeof Flood>;
	repeat: z.infer<typeof Repeat>;
	mentions: z.infer<typeof Mentions>;
	invites: z.infer<typeof Invites>;
	pages: z.infer<typeof Pages>;
	blocked: Array<SoverixProtectionDomain>;
	allowed: Array<SoverixProtectionDomain>;
	partners: Array<SoverixProtectionPartner>;
}

export interface SoverixProtectionResponse extends Omit<SoverixProtectionSettings, 'blocked' | 'allowed' | 'partners'> {
	/** `label`: for people. A domain in its own letters, the name of a partner. */
	blocked: Array<SoverixProtectionDomain & {label: string}>;
	allowed: Array<SoverixProtectionDomain & {label: string}>;
	partners: Array<SoverixProtectionPartner & {label: string}>;
	/** What warnings lead to. It belongs to the word filter, and counts the warnings of both. */
	escalation: SoverixWordFilterEscalation;
	/** log_missing: the log channel is gone. log_public: @everyone can read it. */
	warnings: Array<'log_missing' | 'log_public'>;
}

/**
 * own: an invite of this community. partner: of a partner. always: Soverix or the GIF search. listed: on the list of
 * the mode. lookalike: written with letters that look like a listed site. not_listed: not on the list. unknown: an
 * invite that does not exist, or ended. foreign: an invite of another community. off: the rule is off.
 */
export type SoverixProtectionLinkReason =
	| 'own'
	| 'partner'
	| 'always'
	| 'listed'
	| 'lookalike'
	| 'not_listed'
	| 'unknown'
	| 'foreign'
	| 'off';

export interface SoverixProtectionLinkResult {
	kind: 'invites' | 'pages';
	/** The domain, or the invite as domain/code. */
	text: string;
	platform: SoverixProtectionInvitePlatform | null;
	stopped: boolean;
	reason: SoverixProtectionLinkReason;
}

export interface SoverixProtectionTestResponse {
	/** What would happen to the message. null: the link rules let it through. */
	action: SoverixWordFilterAction | null;
	links: Array<SoverixProtectionLinkResult>;
}
