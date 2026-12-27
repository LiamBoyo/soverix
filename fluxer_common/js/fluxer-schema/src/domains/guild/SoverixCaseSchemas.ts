// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SOVERIX_CASE_ACCESS_KEYS,
	SOVERIX_CASE_KINDS,
	SOVERIX_CASE_MAX_ACCESS_ROLES,
	SOVERIX_CASE_MAX_REASONS,
	SOVERIX_CASE_REASON_MAX_LENGTH,
	SOVERIX_CASE_RETENTION_DAYS,
	SOVERIX_CASE_TEXT_MAX_LENGTH,
	type SoverixCaseAccessKey,
	type SoverixCaseKind,
	type SoverixCaseNotice,
	type SoverixCaseRetentionDays,
	type SoverixCaseSource,
} from '@fluxer/constants/src/SoverixCaseConstants';
import {GuildIdParam} from '@fluxer/schema/src/domains/common/CommonParamSchemas';
import type {SoverixWordFilterOutcome} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import type {UserPartialResponse} from '@fluxer/schema/src/domains/user/UserResponseSchemas';
import {SnowflakeType} from '@fluxer/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

const RoleIds = z.array(SnowflakeType).max(SOVERIX_CASE_MAX_ACCESS_ROLES);
const Text = z.string().trim().min(1).max(SOVERIX_CASE_TEXT_MAX_LENGTH);

export const SoverixCaseSettingsRequest = z.object({
	enabled: z.boolean(),
	retention_days: z.literal([...SOVERIX_CASE_RETENTION_DAYS]),
	/** Missing: it stays as it is. An older client does not know it. */
	log_channel_id: SnowflakeType.nullable().optional(),
	/** The ready reasons, in order. Missing: they stay as they are. */
	reasons: z
		.array(z.string().trim().min(1).max(SOVERIX_CASE_REASON_MAX_LENGTH))
		.max(SOVERIX_CASE_MAX_REASONS)
		.optional(),
	access: z.object({warn: RoleIds, view: RoleIds, manage: RoleIds}),
	/** The locked rows that go back to the default on purpose. Without it an empty one stays locked. */
	reset_access: z.array(z.enum(SOVERIX_CASE_ACCESS_KEYS)).max(SOVERIX_CASE_ACCESS_KEYS.length).default([]),
});
export type SoverixCaseSettingsRequest = z.infer<typeof SoverixCaseSettingsRequest>;
/** What a client sends: snowflakes as strings. */
export type SoverixCaseSettingsBody = z.input<typeof SoverixCaseSettingsRequest>;

export const SoverixCaseParam = GuildIdParam.extend({
	case_number: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
});

export const SoverixCaseListQuery = z.object({
	/** Only older ones: the `next` of the page before. */
	before: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
	user_id: SnowflakeType.optional(),
	/** The moderator. */
	actor_id: SnowflakeType.optional(),
	kind: z.enum(SOVERIX_CASE_KINDS).optional(),
	from: z.coerce.date().optional(),
	to: z.coerce.date().optional(),
});
export type SoverixCaseListQuery = z.infer<typeof SoverixCaseListQuery>;

/** The message that a warning is about. */
export const SoverixCaseMessageRef = z.object({channel_id: SnowflakeType, message_id: SnowflakeType});
export type SoverixCaseMessageRef = z.infer<typeof SoverixCaseMessageRef>;

export const SoverixCaseWarnPreviewQuery = SoverixCaseMessageRef.partial();

export const SoverixCaseWarnRequest = z.object({
	reason: Text,
	/** Whether it counts for the automatic timeout, together with the warnings of the filters. */
	counts: z.boolean().default(true),
	/** Whether the member gets a message about it. */
	notify: z.boolean().default(true),
	/** `quote`: whether the case keeps a part of the message. The link stays either way. */
	message: SoverixCaseMessageRef.extend({quote: z.boolean().default(true)}).nullish(),
});
export type SoverixCaseWarnRequest = z.infer<typeof SoverixCaseWarnRequest>;

export const SoverixCaseTextRequest = z.object({text: Text});
export type SoverixCaseTextRequest = z.infer<typeof SoverixCaseTextRequest>;

export interface SoverixCaseSettings {
	enabled: boolean;
	retention_days: SoverixCaseRetentionDays;
	/** Where the warnings by hand are written, and when one is voided. */
	log_channel_id: string | null;
	/** What moderators can put into the reason of a warning with one click. */
	reasons: Array<string>;
	/** Role ids. */
	access: Record<SoverixCaseAccessKey, Array<string>>;
}

export interface SoverixCaseSettingsResponse extends SoverixCaseSettings {
	/** The rows whose roles were all deleted: only the owner and administrators have access until they are set again. */
	locked_access: Array<SoverixCaseAccessKey>;
	/** log_missing: the log channel is gone. log_public: @everyone can read it, so the entries say less. */
	warnings: Array<'log_missing' | 'log_public'>;
	/** The roles that can read a log channel or the audit log. The offences are visible there too. */
	log_readers: Array<{role_id: string; audit_log: boolean; channel_ids: Array<string>; can_time_out: boolean}>;
	/** The roles the reader may add or remove. */
	manageable_role_ids: Array<string>;
	/** Whether the reader may choose a shorter retention. */
	can_shorten: boolean;
}

/** What the reader may do here. */
export interface SoverixCaseAccessResponse extends Record<SoverixCaseAccessKey, boolean> {
	/** Whether new cases are written, and warnings can be given. */
	enabled: boolean;
}

/** A moderator. `user` is null when the account is gone. */
export interface SoverixCasePerson {
	user_id: string;
	user: UserPartialResponse | null;
}

/** A part of a message as plain text: no mention and no emoji code is left in it. Files are only counted. */
export interface SoverixCaseQuote {
	text: string;
	files: Array<'image' | 'file'>;
}

/** What the warning dialog shows before the warning is given. */
export interface SoverixCaseWarnPreview {
	reasons: Array<string>;
	/** The active warnings of the member. null: the reader may not see the history. */
	active: {count: number /** null: no automatic timeout. */; limit: number | null; timeout_minutes: number} | null;
	/** Whether one more warning that counts brings a timeout. Everyone who can warn learns this. */
	times_out: boolean;
	/** null: it was not asked about a message, or that one cannot be used. `quote` null: nothing in it can be quoted. */
	message: {quote: SoverixCaseQuote | null} | null;
}

export interface SoverixCase {
	number: number;
	kind: SoverixCaseKind;
	source: SoverixCaseSource;
	member: SoverixCasePerson;
	/** null: automatic. */
	actor: SoverixCasePerson | null;
	/** A rule of the message protection, the masked word, or SOVERIX_CASE_ESCALATION_RULE. */
	rule: string | null;
	channel_id: string | null;
	/** The message that a warning by hand is about. */
	message_id: string | null;
	quote: SoverixCaseQuote | null;
	/** There is a quote, but the reader cannot see the channel it is from. */
	quote_hidden: boolean;
	/** The reason, or the text of a note. */
	text: string | null;
	/** For a reset: the warnings that were cleared. For an automatic timeout: the minutes. */
	amount: number | null;
	/** The end of a timeout or a ban, as it was set. */
	until: string | null;
	/** For a warning: whether it counts for the automatic timeout. */
	counts: boolean;
	/** null: no warning by hand, or an older one. */
	notice: SoverixCaseNotice | null;
	created_at: string;
	edited: {by: SoverixCasePerson; at: string} | null;
	voided: {by: SoverixCasePerson; at: string} | null;
	/** What the reader may do with it. */
	editable: boolean;
	voidable: boolean;
}

export interface SoverixCasePage {
	cases: Array<SoverixCase>;
	/** For `before`. null: there are no older ones. A page can be short, or empty, and still have a next one. */
	next: number | null;
}

/** The valid cases of a member by kind. */
export interface SoverixCaseSummary {
	counts: Partial<Record<SoverixCaseKind, number>>;
	voided: number;
}

export interface SoverixCaseWarnResponse {
	/** null: the warning was given, but the case could not be stored. */
	case: SoverixCase | null;
	/** null: it does not count, or it could not be counted. */
	outcome: SoverixWordFilterOutcome | null;
	/** Whether a direct message is on its way. The notice of the case tells later whether it arrived. */
	notified: boolean;
}

export interface SoverixCaseVoidResponse {
	case: SoverixCase;
	/** The warning was still active, and does not count any more. */
	warning_removed: boolean;
}
