// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	formatSoverixTag,
	parseSoverixVersion,
	SOVERIX_NEWS_ALT_MAX,
	SOVERIX_NEWS_BODY_MAX,
	SOVERIX_NEWS_COLOR_KEYS,
	SOVERIX_NEWS_INTRO_MAX,
	SOVERIX_NEWS_SECTION_TITLE_MAX,
	SOVERIX_NEWS_SECTION_TYPES,
	SOVERIX_NEWS_SECTIONS_MAX,
	SOVERIX_NEWS_TITLE_MAX,
} from '@fluxer/constants/src/SoverixNewsConstants';
import {z} from 'zod';

/** English is always there. Where the Hungarian text is null, Hungarian clients show the English one. */
const localized = (max: number) =>
	z.strictObject({
		en: z.string().trim().min(1).max(max),
		hu: z
			.string()
			.trim()
			.max(max)
			.nullish()
			.transform((text) => text || null),
	});
const optional = <T extends z.ZodType>(schema: T) => schema.nullish().transform((value) => value ?? null);

export type SoverixNewsText = {en: string; hu: string | null};

const Section = z
	.strictObject({
		type: z.enum(SOVERIX_NEWS_SECTION_TYPES),
		/** Only of custom sections. */
		title: optional(localized(SOVERIX_NEWS_SECTION_TITLE_MAX)),
		color: optional(z.enum(SOVERIX_NEWS_COLOR_KEYS)),
		body: localized(SOVERIX_NEWS_BODY_MAX),
	})
	.refine((section) => section.type !== 'custom' || section.title !== null, {
		message: 'A custom section needs a title',
		path: ['title'],
	})
	.transform((section) => (section.type === 'custom' ? section : {...section, title: null, color: null}));
export type SoverixNewsSection = z.output<typeof Section>;

const Content = {
	title: localized(SOVERIX_NEWS_TITLE_MAX),
	intro: optional(localized(SOVERIX_NEWS_INTRO_MAX)),
	/** Describes the cover image for screen readers. */
	cover_alt: optional(localized(SOVERIX_NEWS_ALT_MAX)),
	sections: z.array(Section).max(SOVERIX_NEWS_SECTIONS_MAX),
};
export const SoverixNewsContentSchema = z.strictObject(Content);
export type SoverixNewsContent = z.output<typeof SoverixNewsContentSchema>;

/** A release tag. The spelling of the desktop client is accepted too. */
const ReleaseTag = z
	.string()
	.trim()
	.transform((text, ctx) => {
		const version = parseSoverixVersion(text);
		if (version) return formatSoverixTag(version);
		ctx.addIssue({code: 'custom', message: 'Use a release tag like 20261229.3'});
		return z.NEVER;
	});

export const SoverixNewsEntryRequest = z.strictObject({
	...Content,
	release: optional(ReleaseTag),
	min_client_version: optional(ReleaseTag),
	pinned: z.boolean().default(false),
	instant: z.boolean().default(false),
});
export type SoverixNewsEntryRequest = z.output<typeof SoverixNewsEntryRequest>;

/**
 * WHATSNEW-<tag>.json, written with the release scripts. Strict on purpose: it cannot ask to be published, scheduled,
 * pinned or shown at once.
 */
export const SoverixNewsReleaseFile = z.union([
	z.strictObject({release: ReleaseTag, skip: z.literal(true)}),
	z.strictObject({
		...Content,
		sections: Content.sections.min(1),
		release: ReleaseTag,
		min_client_version: ReleaseTag.nullable(),
	}),
]);
export type SoverixNewsReleaseFile = z.output<typeof SoverixNewsReleaseFile>;

export interface SoverixNewsCover {
	id: string;
	/** Starts with a_ when the image is animated. */
	hash: string;
	width: number;
	height: number;
}

export interface SoverixNewsEntry extends SoverixNewsContent {
	id: string;
	/** null: a draft, only staff gets those. In the future: scheduled, only for staff too. */
	publish_at: string | null;
	pinned: boolean;
	cover: SoverixNewsCover | null;
}

export interface SoverixNewsStateResponse {
	enabled: boolean;
	/** Staff can look at the drafts in the window, also while the feature is turned off. */
	can_preview: boolean;
	/** The window may open by itself. The user decides. */
	auto_show: boolean;
	/** Not read yet, the pinned ones first, then the newest. */
	unread: Array<SoverixNewsEntry>;
}

export interface SoverixNewsHistoryResponse {
	entries: Array<SoverixNewsEntry>;
	has_more: boolean;
}

/** SOVERIX_NEWS_STATE. Only what changed. */
export interface SoverixNewsStateEvent {
	read_ids?: Array<string>;
	auto_show?: boolean;
}

export type SoverixNewsStatus = 'draft' | 'scheduled' | 'published';

export interface SoverixNewsAdminEntry extends SoverixNewsEntry {
	status: SoverixNewsStatus;
	release: string | null;
	min_client_version: string | null;
	instant: boolean;
	/** Loaded by a deploy, or written in the admin panel. */
	source: 'admin' | 'release';
	cover_url: string | null;
	updated_at: string;
}

export interface SoverixNewsAdminResponse {
	enabled: boolean;
	popup_gap_days: number;
	/** The release this server runs, to compare versions with. null: not a release. */
	server_version: string | null;
	entries: Array<SoverixNewsAdminEntry>;
}
