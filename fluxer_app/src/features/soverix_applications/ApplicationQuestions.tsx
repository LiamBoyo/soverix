// SPDX-License-Identifier: AGPL-3.0-or-later

import {applicationText} from '@app/features/soverix_applications/ApplicationMessages';
import styles from '@app/features/soverix_applications/Applications.module.css';
import {Button} from '@app/features/ui/button/Button';
import {Checkbox} from '@app/features/ui/checkbox/Checkbox';
import {Input, Textarea} from '@app/features/ui/components/form/FormInput';
import {RadioGroup} from '@app/features/ui/radio_group/RadioGroup';
import {SOVERIX_ANSWER_MAX_LENGTH} from '@fluxer/constants/src/SoverixApplicationConstants';
import type {SoverixAnswerProblem} from '@fluxer/constants/src/SoverixApplicationRules';
import type {
	SoverixAnsweredQuestion,
	SoverixQuestion,
} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useId, useState} from 'react';

type Answer = string | Array<string>;

interface QuestionFieldProps {
	question: SoverixQuestion;
	answer: Answer | undefined;
	onChange: (answer: Answer) => void;
	problem: SoverixAnswerProblem | null;
}

export const QuestionField: React.FC<QuestionFieldProps> = observer(({question, answer, onChange, problem}) => {
	const {type, text, options, required} = question;
	const id = useId();
	// A cleared radio group has to forget its own choice too.
	const [cleared, setCleared] = useState(0);
	const chosen = Array.isArray(answer) ? answer : [];
	const written = typeof answer === 'string' ? answer : '';
	const error = problem && applicationText(`problem_${problem}`);
	const label = (
		<>
			<span dir="auto" data-flx="soverix-applications.question-field.text">
				{text}
			</span>
			{required && (
				<span className={styles.required} data-flx="soverix-applications.question-field.required">
					({applicationText('required')})
				</span>
			)}
		</>
	);
	const common = {
		id: `${id}-field`,
		'aria-labelledby': `${id}-label`,
		'aria-describedby': error ? `${id}-problem` : undefined,
		'aria-invalid': Boolean(error),
		'aria-required': required,
		dir: 'auto' as const,
		value: written,
	};
	const isText = type === 'short' || type === 'long';
	const body = (
		<>
			{type === 'short' && (
				<Input
					{...common}
					maxLength={SOVERIX_ANSWER_MAX_LENGTH.short}
					autoComplete="off"
					onChange={(event) => onChange(event.target.value)}
					data-flx="soverix-applications.question-field.short"
				/>
			)}
			{type === 'long' && (
				<Textarea
					{...common}
					label={null}
					minRows={4}
					maxRows={12}
					maxLength={SOVERIX_ANSWER_MAX_LENGTH.long}
					showCharacterCount
					onChange={(event) => onChange(event.target.value)}
					data-flx="soverix-applications.question-field.long"
				/>
			)}
			{type === 'single' && (
				<>
					<RadioGroup<string>
						key={cleared}
						options={options.map((option) => ({
							value: option,
							name: (
								<span className={styles.option} dir="auto" data-flx="soverix-applications.question-field.option">
									{option}
								</span>
							),
						}))}
						value={options.includes(chosen[0]!) ? chosen[0]! : null}
						onChange={(option) => onChange([option])}
						aria-labelledby={`${id}-label`}
						data-flx="soverix-applications.question-field.single"
					/>
					{!required && chosen.length > 0 && (
						<Button
							variant="secondary"
							small
							fitContent
							onClick={() => {
								onChange([]);
								setCleared(cleared + 1);
							}}
							data-flx="soverix-applications.question-field.clear"
						>
							{applicationText('clearChoice')}
						</Button>
					)}
				</>
			)}
			{type === 'multiple' && (
				<div className={styles.options} data-flx="soverix-applications.question-field.multiple">
					{options.map((option) => (
						<Checkbox
							key={option}
							checked={chosen.includes(option)}
							onChange={(checked) =>
								onChange(options.filter((other) => (other === option ? checked : chosen.includes(other))))
							}
							data-flx="soverix-applications.question-field.checkbox"
						>
							<span className={styles.option} dir="auto" data-flx="soverix-applications.question-field.option--2">
								{option}
							</span>
						</Checkbox>
					))}
				</div>
			)}
			{error && (
				<div
					id={`${id}-problem`}
					className={styles.problem}
					role="alert"
					data-flx="soverix-applications.question-field.problem"
				>
					{error}
				</div>
			)}
		</>
	);
	if (isText) {
		return (
			<div className={styles.question} data-question={question.id} data-flx="soverix-applications.question-field.root">
				<label
					id={`${id}-label`}
					htmlFor={`${id}-field`}
					className={styles.questionLabel}
					data-flx="soverix-applications.question-field.label"
				>
					{label}
				</label>
				{body}
			</div>
		);
	}
	return (
		<fieldset
			className={styles.question}
			data-question={question.id}
			aria-describedby={error ? `${id}-problem` : undefined}
			data-flx="soverix-applications.question-field.group"
		>
			<legend id={`${id}-label`} className={styles.questionLabel} data-flx="soverix-applications.question-field.legend">
				{label}
			</legend>
			{body}
		</fieldset>
	);
});

interface AnswerListProps {
	/** The questions as they were when they were answered. */
	answers: ReadonlyArray<SoverixAnsweredQuestion>;
	/** What stands in the place of a missing answer. */
	none: 'noAnswer' | 'noOwnAnswer';
}

type GivenAnswerProps = Pick<SoverixAnsweredQuestion, 'answer'> & Pick<AnswerListProps, 'none'>;

const GivenAnswer: React.FC<GivenAnswerProps> = observer(({answer, none}) => {
	if (answer === null || answer.length === 0) {
		return (
			<dd className={styles.answerNone} data-flx="soverix-applications.given-answer.none">
				{applicationText(none)}
			</dd>
		);
	}
	if (typeof answer === 'string') {
		return (
			<dd className={styles.answerText} dir="auto" data-flx="soverix-applications.given-answer.text">
				{answer}
			</dd>
		);
	}
	return (
		<dd className={styles.answerText} data-flx="soverix-applications.given-answer.options">
			<ul className={styles.answerList} data-flx="soverix-applications.given-answer.list">
				{answer.map((option) => (
					<li key={option} dir="auto" data-flx="soverix-applications.given-answer.option">
						{option}
					</li>
				))}
			</ul>
		</dd>
	);
});

export const AnswerList: React.FC<AnswerListProps> = observer(({answers, none}) => (
	<dl className={styles.answers} data-flx="soverix-applications.answer-list.list">
		{answers.map(({id, text, answer}) => (
			<div key={id} className={styles.answer} data-flx="soverix-applications.answer-list.answer">
				<dt className={styles.answerQuestion} dir="auto" data-flx="soverix-applications.answer-list.question">
					{text}
				</dt>
				<GivenAnswer answer={answer} none={none} data-flx="soverix-applications.answer-list.given" />
			</div>
		))}
	</dl>
));
