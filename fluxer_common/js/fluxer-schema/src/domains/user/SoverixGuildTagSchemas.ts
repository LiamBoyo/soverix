// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	isSoverixGuildTagBadge,
	SOVERIX_GUILD_TAG_MAX_COLOR,
	SOVERIX_GUILD_TAG_PATTERN,
	type SoverixGuildTagBadge,
} from '@fluxer/constants/src/SoverixGuildTagConstants';
import {z} from 'zod';

export const SoverixGuildTagBadgeSchema = z.custom<SoverixGuildTagBadge>(isSoverixGuildTagBadge);

/** The tag a user wears, as sent on every partial user. null means no active tag. */
export const SoverixGuildTagPartial = z.object({
	guild_id: z.string(),
	tag: z.string(),
	badge: SoverixGuildTagBadgeSchema,
	color: z.number().int(),
});
export type SoverixGuildTagPartial = z.infer<typeof SoverixGuildTagPartial>;

export const SoverixGuildTagUpdateRequest = z.object({
	enabled: z.boolean(),
	// ASCII only before upper-casing, so a dotless i (U+0131) or sharp s (U+00DF) cannot turn into an allowed letter.
	tag: z
		.string()
		.regex(/^[A-Za-z0-9]{2,4}$/)
		.transform((value) => value.toUpperCase())
		.refine((value) => SOVERIX_GUILD_TAG_PATTERN.test(value)),
	badge: SoverixGuildTagBadgeSchema,
	color: z.number().int().min(0).max(SOVERIX_GUILD_TAG_MAX_COLOR),
});
export type SoverixGuildTagUpdateRequest = z.infer<typeof SoverixGuildTagUpdateRequest>;

export const SoverixGuildTagAssignRequest = SoverixGuildTagUpdateRequest.omit({enabled: true});
export type SoverixGuildTagAssignRequest = z.infer<typeof SoverixGuildTagAssignRequest>;

export interface SoverixGuildTagSettingsResponse {
	configured: boolean;
	enabled: boolean;
	tag: string | null;
	badge: string | null;
	color: number | null;
	staff_disabled: boolean;
	/** ISO time of the next allowed change, or null when a change is allowed now. */
	next_change_at: string | null;
}

export interface SoverixGuildTagCardResponse {
	tag: SoverixGuildTagPartial;
	guild: {id: string; name: string; icon: string | null; member_count: number; discoverable: boolean};
}

export interface SoverixOwnGuildTagResponse {
	selected_guild_id: string | null;
	options: Array<SoverixGuildTagPartial>;
}

export interface SoverixGuildTagIconVariant {
	id: string;
	badge: SoverixGuildTagBadge;
	name: string;
	image_url: string;
}

export interface SoverixGuildTagIcon {
	id: string;
	name: string;
	/** Never empty. The first one is the default. */
	variants: Array<SoverixGuildTagIconVariant>;
}

export interface SoverixGuildTagIconCategory {
	id: string;
	name: string;
	icons: Array<SoverixGuildTagIcon>;
}
