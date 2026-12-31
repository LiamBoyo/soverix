// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SOVERIX_ANSWER_MAX_LENGTH,
	SOVERIX_APPLICATION_ACTIONS,
	SOVERIX_APPLICATION_LEFTOVERS,
	SOVERIX_APPLICATION_LISTS,
	SOVERIX_APPLICATION_MAX_COOLDOWN_DAYS,
	SOVERIX_APPLICATION_MAX_QUESTIONS,
	SOVERIX_APPLICATION_MAX_REVIEWER_ROLES,
	SOVERIX_APPLICATION_MAX_REVIEWER_USERS,
	SOVERIX_APPLICATION_REASON_MAX_LENGTH,
	SOVERIX_QUESTION_MAX_LENGTH,
	SOVERIX_QUESTION_MAX_OPTIONS,
	SOVERIX_QUESTION_MIN_OPTIONS,
	SOVERIX_QUESTION_OPTION_MAX_LENGTH,
	SOVERIX_QUESTION_TYPES,
	type SoverixApplicationList,
	type SoverixApplicationStatus,
} from '@fluxer/constants/src/SoverixApplicationConstants';
import type {
	SoverixOnboardingImage,
	SoverixOnboardingRule,
} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';
import type {UserPartialResponse} from '@fluxer/schema/src/domains/user/UserResponseSchemas';
import {SnowflakeType} from '@fluxer/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

const Question = z
	.object({
		/** Chosen by the client. An answer that somebody has begun to write belongs to it. */
		id: z.string().regex(/^[a-z0-9]{1,16}$/u),
		type: z.enum(SOVERIX_QUESTION_TYPES),
		text: z.string().trim().min(1).max(SOVERIX_QUESTION_MAX_LENGTH),
		required: z.boolean(),
		/** Empty for the questions that are answered with a text. */
		options: z
			.array(z.string().trim().min(1).max(SOVERIX_QUESTION_OPTION_MAX_LENGTH))
			.max(SOVERIX_QUESTION_MAX_OPTIONS)
			.refine((options) => new Set(options).size === options.length, {message: 'Duplicate option'}),
	})
	.refine(
		({type, options}) =>
			type === 'short' || type === 'long' ? options.length === 0 : options.length >= SOVERIX_QUESTION_MIN_OPTIONS,
		{message: 'Wrong number of options', path: ['options']},
	);
export type SoverixQuestion = z.infer<typeof Question>;

/** A missing field stays as it is. */
export const SoverixApplicationSettingsRequest = z.object({
	enabled: z.boolean().optional(),
	/** Needed when `enabled` turns false and there are open applications. */
	open_applications: z.enum(SOVERIX_APPLICATION_LEFTOVERS).optional(),
	questions: z
		.array(Question)
		.max(SOVERIX_APPLICATION_MAX_QUESTIONS)
		.refine((questions) => new Set(questions.map(({id}) => id)).size === questions.length, {
			message: 'Duplicate question',
		})
		.optional(),
	/** Only the owner and administrators can change these two: reviewers read what others wrote about themselves. */
	reviewer_role_ids: z.array(SnowflakeType).max(SOVERIX_APPLICATION_MAX_REVIEWER_ROLES).optional(),
	reviewer_user_ids: z.array(SnowflakeType).max(SOVERIX_APPLICATION_MAX_REVIEWER_USERS).optional(),
	cooldown_days: z.number().int().min(0).max(SOVERIX_APPLICATION_MAX_COOLDOWN_DAYS).optional(),
	/** Where new applications are announced. null: nowhere. */
	channel_id: SnowflakeType.nullable().optional(),
});
export type SoverixApplicationSettingsRequest = z.infer<typeof SoverixApplicationSettingsRequest>;
export type SoverixApplicationSettingsBody = z.input<typeof SoverixApplicationSettingsRequest>;

/** How somebody gets to the form: an invite, or the community itself when they may see its form without one. */
export const SoverixApplicationFormQuery = z
	.object({invite: z.string().min(1).max(100).optional(), guild_id: SnowflakeType.optional()})
	.refine(({invite, guild_id}) => invite !== undefined || guild_id !== undefined, {message: 'Missing community'});

export const SoverixApplicationSubmitRequest = z.object({
	invite: z.string().min(1).max(100).nullable().optional(),
	guild_id: SnowflakeType,
	form_version: z.number().int().min(1),
	/** The version of the rules they accepted. null: the form showed none. */
	rules_version: z.number().int().min(1).nullable(),
	answers: z
		.array(
			z.object({
				id: z.string().max(16),
				/** The API checks it against the question. */
				answer: z.union([
					z.string().max(SOVERIX_ANSWER_MAX_LENGTH.long * 2),
					z.array(z.string().max(SOVERIX_QUESTION_OPTION_MAX_LENGTH)).max(SOVERIX_QUESTION_MAX_OPTIONS),
				]),
			}),
		)
		.max(SOVERIX_APPLICATION_MAX_QUESTIONS),
});
export type SoverixApplicationSubmitRequest = z.infer<typeof SoverixApplicationSubmitRequest>;
export type SoverixApplicationSubmitBody = z.input<typeof SoverixApplicationSubmitRequest>;

export const SoverixApplicationListQuery = z.object({
	list: z.enum(Object.keys(SOVERIX_APPLICATION_LISTS) as [SoverixApplicationList, ...Array<SoverixApplicationList>]),
	/** `next` of the page before. */
	after: z.string().max(64).optional(),
});

export const SoverixApplicationDecisionRequest = z.object({
	/** The one the reviewer has read. */
	application_id: z.string().max(64),
	action: z.enum(SOVERIX_APPLICATION_ACTIONS),
	/** Not for `accept`. It is part of the data export of the applicant either way. */
	reason: z
		.string()
		.trim()
		.max(SOVERIX_APPLICATION_REASON_MAX_LENGTH)
		.nullable()
		.optional()
		.transform((value) => value || null),
	/** Whether the applicant gets the reason. */
	share_reason: z.boolean().optional().default(false),
});
export type SoverixApplicationDecisionRequest = z.infer<typeof SoverixApplicationDecisionRequest>;
export type SoverixApplicationDecisionBody = z.input<typeof SoverixApplicationDecisionRequest>;

/** A question as it was when it was answered. */
export interface SoverixAnsweredQuestion extends Omit<SoverixQuestion, 'id'> {
	id: string;
	answer: string | Array<string> | null;
}

export interface SoverixApplicationGuild {
	id: string;
	name: string;
	icon: string | null;
}

/** Who can read an application, as the applicant learns it: no names of people. */
export interface SoverixApplicationReaders {
	role_names: Array<string>;
	/** Members who were chosen one by one. */
	user_count: number;
}

export interface SoverixApplicationForm {
	guild: SoverixApplicationGuild;
	/** Not open: why nobody can apply now. */
	paused: 'instance' | 'raid' | 'invites' | 'full' | null;
	form_version: number;
	intro: {title: string; text: string} | null;
	image: SoverixOnboardingImage | null;
	rules: Array<SoverixOnboardingRule>;
	/** null: there are no rules to accept. */
	rules_version: number | null;
	questions: Array<SoverixQuestion>;
	readers: SoverixApplicationReaders;
	/** Their earlier application there, when it is still kept. */
	application: SoverixOwnApplication | null;
}

/** What applicants see of their own one. Never who decided. */
export interface SoverixOwnApplication {
	guild: SoverixApplicationGuild;
	application_id: string;
	status: SoverixApplicationStatus;
	created_at: string;
	changed_at: string;
	/** null: they are deleted. */
	answers: Array<SoverixAnsweredQuestion> | null;
	/** Only when the reviewer shared it. */
	reason: string | null;
	/** When this status ends: an open one expires, an approved one has to be used by then. */
	until: string;
	/** Whether they can apply again, and from when. null: not while this one is open or approved, or as a member. */
	reapply_at: string | null;
}

/** A join that was refused because it needs an application. The client opens the form for it. */
export interface SoverixApplicationOffer {
	guild: SoverixApplicationGuild;
	invite: string | null;
	created_at: string;
	/** The form has not been opened yet, so the client opens it by itself. */
	fresh: boolean;
}

export interface SoverixOwnApplicationsResponse {
	/** Whether the instance has applications turned on. */
	enabled: boolean;
	applications: Array<SoverixOwnApplication>;
	offers: Array<SoverixApplicationOffer>;
	/** Communities whose applications the user may read. */
	reviews: Array<{guild_id: string; open: number}>;
}

export interface SoverixApplicationStateEvent {
	guild_id: string;
	/** null: deleted. */
	application: SoverixOwnApplication | null;
}

export interface SoverixApplicationPerson {
	user_id: string;
	/** null: the account is deleted. */
	user: UserPartialResponse | null;
}

/** What reviewers see. */
export interface SoverixReviewedApplication {
	application_id: string;
	applicant: SoverixApplicationPerson;
	status: SoverixApplicationStatus;
	created_at: string;
	changed_at: string;
	until: string;
	answers: Array<SoverixAnsweredQuestion> | null;
	/** How many times they have applied, this one included, as far as it is still known. */
	attempt: number;
	account_created_at: string;
	decided_by: SoverixApplicationPerson | null;
	reason: string | null;
	reason_shared: boolean;
	/** Whether they are banned from the community by now. Only for an open one. */
	banned: boolean;
}

export interface SoverixApplicationListResponse {
	applications: Array<SoverixReviewedApplication>;
	next: string | null;
	open: number;
	/** Whether the reviewer may also ban. */
	can_ban: boolean;
	/** Closed ones from before this are left out: this reviewer was added later. null: nothing is left out. */
	since: string | null;
}

/** Why somebody who was accepted is not a member yet. They can join on their own when it is over. */
export type SoverixApplicationJoinProblem = 'guild_limit' | 'guild_full' | 'account' | 'other';

export interface SoverixApplicationDecisionResponse {
	application: SoverixReviewedApplication;
	/** Only for `accept`. null: they are a member. */
	join_problem: SoverixApplicationJoinProblem | null;
	/** Only for `ban`: the rejection stands, but the ban did not work. */
	ban_failed: boolean;
}

export type SoverixApplicationWarning =
	/** Everybody without a role can see the channel, so the name of every applicant is public there. */
	| 'channel_public'
	| 'channel_missing'
	/** Whoever looks around can read the public channels without an application. */
	| 'preview_on'
	/** New accounts are sent there with an automatic invite, so each of them is asked to apply. */
	| 'auto_join'
	| 'no_rules';

export interface SoverixApplicationSettingsResponse {
	/** Whether the instance has applications turned on. */
	available: boolean;
	enabled: boolean;
	questions: Array<SoverixQuestion>;
	reviewer_role_ids: Array<string>;
	reviewers: Array<SoverixApplicationPerson>;
	cooldown_days: number;
	channel_id: string | null;
	open_count: number;
	/** Whether this user may change who reviews. */
	can_choose_reviewers: boolean;
	warnings: Array<SoverixApplicationWarning>;
}
