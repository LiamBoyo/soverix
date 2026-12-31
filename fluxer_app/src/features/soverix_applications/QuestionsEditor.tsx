// SPDX-License-Identifier: AGPL-3.0-or-later

import {applicationText} from '@app/features/soverix_applications/ApplicationMessages';
import {
	findQuestionProblem,
	hasOptions,
	newQuestion,
	type QuestionDraft,
} from '@app/features/soverix_applications/ApplicationSettingsDraft';
import styles from '@app/features/soverix_applications/Applications.module.css';
import {moveItem} from '@app/features/soverix_onboarding/OnboardingDraft';
import {ItemCard} from '@app/features/soverix_onboarding/OnboardingSectionEditor';
import homeStyles from '@app/features/soverix_server_home/ServerHome.module.css';
import {Button} from '@app/features/ui/button/Button';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Input, Textarea} from '@app/features/ui/components/form/FormInput';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {
	SOVERIX_APPLICATION_MAX_QUESTIONS,
	SOVERIX_QUESTION_MAX_LENGTH,
	SOVERIX_QUESTION_OPTION_MAX_LENGTH,
	SOVERIX_QUESTION_TYPES,
	type SoverixQuestionType,
} from '@fluxer/constants/src/SoverixApplicationConstants';
import {isSoverixQuestionSensitive} from '@fluxer/constants/src/SoverixApplicationRules';
import {useLingui} from '@lingui/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';

interface QuestionsEditorProps {
	questions: ReadonlyArray<QuestionDraft>;
	showProblems: boolean;
	disabled: boolean;
	onChange: (questions: ReadonlyArray<QuestionDraft>) => void;
}

export const QuestionsEditor: React.FC<QuestionsEditorProps> = observer(
	({questions, showProblems, disabled, onChange}) => {
		useLingui();
		return (
			<>
				{questions.length > 0 && (
					<ol className={homeStyles.plainList} data-flx="soverix-applications.questions-editor.list">
						{questions.map((question, index) => {
							const {id, type, text, required, options} = question;
							const change = (patch: Partial<QuestionDraft>) =>
								onChange(questions.map((other) => (other.id === id ? {...other, ...patch} : other)));
							const problem = showProblems ? findQuestionProblem(question) : null;
							const problemText = problem && applicationText(problem, {max: SOVERIX_QUESTION_OPTION_MAX_LENGTH});
							return (
								<ItemCard
									key={id}
									name={applicationText('questionName', {number: index + 1})}
									index={index}
									count={questions.length}
									disabled={disabled}
									onMove={(step) => onChange(moveItem(questions, index, step))}
									onRemove={() => onChange(questions.filter((other) => other.id !== id))}
									data-flx="soverix-applications.questions-editor.card"
								>
									<Input
										label={applicationText('questionText')}
										value={text}
										maxLength={SOVERIX_QUESTION_MAX_LENGTH}
										onChange={(event) => change({text: event.target.value})}
										error={problem === 'q_text' ? (problemText ?? undefined) : undefined}
										disabled={disabled}
										data-flx="soverix-applications.questions-editor.text"
									/>
									<Combobox<string>
										label={applicationText('questionType')}
										value={type}
										options={SOVERIX_QUESTION_TYPES.map((value) => ({
											value,
											label: applicationText(`type_${value}`),
										}))}
										onChange={(value) => change({type: value as SoverixQuestionType})}
										isSearchable={false}
										disabled={disabled}
										data-flx="soverix-applications.questions-editor.type"
									/>
									{hasOptions(type) && (
										<Textarea
											label={applicationText('options')}
											value={options}
											minRows={3}
											maxRows={10}
											onChange={(event) => change({options: event.target.value})}
											error={problem && problem !== 'q_text' ? (problemText ?? undefined) : undefined}
											disabled={disabled}
											data-flx="soverix-applications.questions-editor.options"
										/>
									)}
									{isSoverixQuestionSensitive(text, ...(hasOptions(type) ? [options] : [])) && (
										<div
											className={clsx(styles.note, styles.noteWarning)}
											role="note"
											data-flx="soverix-applications.questions-editor.sensitive"
										>
											{applicationText('questionSensitive')}
										</div>
									)}
									<Switch
										label={applicationText('questionRequired')}
										value={required}
										onChange={(value) => change({required: value})}
										disabled={disabled}
										data-flx="soverix-applications.questions-editor.required"
									/>
								</ItemCard>
							);
						})}
					</ol>
				)}
				<Button
					variant="secondary"
					fitContent
					onClick={() => onChange([...questions, newQuestion()])}
					disabled={disabled || questions.length >= SOVERIX_APPLICATION_MAX_QUESTIONS}
					data-flx="soverix-applications.questions-editor.add"
				>
					{applicationText('addQuestion')}
				</Button>
			</>
		);
	},
);
