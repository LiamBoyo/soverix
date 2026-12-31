// SPDX-License-Identifier: AGPL-3.0-or-later

import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import {
	SOVERIX_QUESTION_MAX_OPTIONS,
	SOVERIX_QUESTION_MIN_OPTIONS,
	SOVERIX_QUESTION_OPTION_MAX_LENGTH,
	type SoverixQuestionType,
} from '@fluxer/constants/src/SoverixApplicationConstants';
import type {
	SoverixApplicationSettingsBody,
	SoverixApplicationSettingsResponse,
	SoverixQuestion,
} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';

export interface QuestionDraft {
	id: string;
	type: SoverixQuestionType;
	text: string;
	required: boolean;
	/** As it is written, one option in each line. Stays when the type changes to one without options. */
	options: string;
}

export interface ReviewerDraft {
	id: string;
	/** null: the account is deleted. */
	name: string | null;
}

export interface ApplicationSettingsDraft {
	enabled: boolean;
	questions: ReadonlyArray<QuestionDraft>;
	reviewerRoleIds: ReadonlyArray<string>;
	reviewers: ReadonlyArray<ReviewerDraft>;
	cooldownDays: number;
	channelId: string | null;
}

/** Never used again: an answer that somebody has begun to write belongs to the id. */
export const newQuestion = (): QuestionDraft => ({
	id: Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => (byte % 36).toString(36)).join(''),
	type: 'short',
	text: '',
	required: true,
	options: '',
});

export const hasOptions = (type: SoverixQuestionType): boolean => type === 'single' || type === 'multiple';

const optionsOf = ({type, options}: QuestionDraft): Array<string> =>
	hasOptions(type)
		? options
				.split('\n')
				.map((option) => option.trim())
				.filter((option) => option !== '')
		: [];

export type QuestionProblem = 'q_text' | 'q_options' | 'q_option_long';

export function findQuestionProblem(question: QuestionDraft): QuestionProblem | null {
	if (!question.text.trim()) return 'q_text';
	if (!hasOptions(question.type)) return null;
	const options = optionsOf(question);
	if (options.some((option) => option.length > SOVERIX_QUESTION_OPTION_MAX_LENGTH)) return 'q_option_long';
	const isCountRight = options.length >= SOVERIX_QUESTION_MIN_OPTIONS && options.length <= SOVERIX_QUESTION_MAX_OPTIONS;
	return isCountRight && new Set(options).size === options.length ? null : 'q_options';
}

export const toSettingsDraft = (settings: SoverixApplicationSettingsResponse): ApplicationSettingsDraft => ({
	enabled: settings.enabled,
	questions: settings.questions.map((question) => ({...question, options: question.options.join('\n')})),
	reviewerRoleIds: settings.reviewer_role_ids,
	reviewers: settings.reviewers.map(({user_id: id, user}) => ({
		id,
		name: user && NicknameUtils.getDisplayName(user),
	})),
	cooldownDays: settings.cooldown_days,
	channelId: settings.channel_id,
});

/** Only what changed: another tab or person may have saved the rest in the meantime. */
export function toSettingsUpdate(
	draft: ApplicationSettingsDraft,
	saved: ApplicationSettingsDraft,
): SoverixApplicationSettingsBody {
	const full = (from: ApplicationSettingsDraft) => ({
		enabled: from.enabled,
		questions: from.questions.map(
			(question): SoverixQuestion => ({...question, text: question.text.trim(), options: optionsOf(question)}),
		),
		reviewer_role_ids: [...from.reviewerRoleIds],
		reviewer_user_ids: from.reviewers.map(({id}) => id),
		cooldown_days: from.cooldownDays,
		channel_id: from.channelId,
	});
	const before = full(saved);
	return Object.fromEntries(
		Object.entries(full(draft)).filter(
			([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key as keyof typeof before]),
		),
	);
}
