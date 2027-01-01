// SPDX-License-Identifier: AGPL-3.0-or-later

import type {SocialPoll, SocialPollInput} from '@app/features/soverix_social/api/SocialApi';
import {countCharacters} from '@app/features/soverix_social/components/SocialMediaDraft';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialFeed} from '@app/features/soverix_social/state/SocialFeed';
import type {I18n} from '@lingui/core';
import {useLingui} from '@lingui/react/macro';
import {PlusIcon, XIcon} from '@phosphor-icons/react';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import {useState} from 'react';

const HOUR_MS = 3_600_000;
const DEADLINE_PRESETS = [
	{choice: 'none', label: S.pollDurationNone, ms: null},
	{choice: '1h', label: S.pollDuration1h, ms: HOUR_MS},
	{choice: '1d', label: S.pollDuration1d, ms: 24 * HOUR_MS},
	{choice: '3d', label: S.pollDuration3d, ms: 3 * 24 * HOUR_MS},
	{choice: '7d', label: S.pollDuration7d, ms: 7 * 24 * HOUR_MS},
	{choice: 'custom', label: S.pollDurationCustom, ms: null},
] as const;

export type DeadlineChoice = (typeof DEADLINE_PRESETS)[number]['choice'];

export interface PollLimits {
	readonly minOptions: number;
	readonly maxOptions: number;
	readonly optionMaxLength: number;
	readonly minDurationSeconds: number;
	readonly maxDurationSeconds: number;
}

export function pollLimits(): PollLimits {
	const poll = SocialFeed.config?.poll;
	return {
		minOptions: poll?.min_options ?? 2,
		maxOptions: poll?.max_options ?? 10,
		optionMaxLength: poll?.option_max_length ?? 80,
		minDurationSeconds: poll?.min_duration_seconds ?? 300,
		maxDurationSeconds: poll?.max_duration_seconds ?? 30 * 86_400,
	};
}

/** `YYYY-MM-DDTHH:mm` in local time, the value format of `<input type="datetime-local">`. */
export function toLocalInputValue(date: Date): string {
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
		date.getMinutes(),
	)}`;
}

export interface SocialPollDraft {
	readonly options: ReadonlyArray<string>;
	readonly multipleChoice: boolean;
	readonly showVoters: boolean;
	readonly deadline: DeadlineChoice;
	readonly customDeadline: string;
	readonly limits: PollLimits;
	setOption(index: number, value: string): void;
	addOption(): void;
	removeOption(index: number): void;
	setMultipleChoice(value: boolean): void;
	setShowVoters(value: boolean): void;
	setDeadline(choice: DeadlineChoice): void;
	setCustomDeadline(value: string): void;
	/** Why the poll cannot be sent yet; `quiet` problems (empty fields) are not shown as errors. */
	problem(i18n: I18n): {message: string; quiet: boolean} | null;
	/** The poll as the API takes it; preset deadlines count from now. */
	toInput(): SocialPollInput;
	/** Whether the draft differs from the poll it was opened with. */
	changed(): boolean;
	/** Back to the state it was opened with. */
	reset(): void;
}

/** A poll being written (composer) or edited (post editor, only before the first vote). */
export function useSocialPollDraft(initial?: SocialPoll | null): SocialPollDraft {
	const limits = pollLimits();
	const initialOptions = initial?.options.map((option) => option.label) ?? ['', ''];
	const initialCustom = initial?.ends_at ? toLocalInputValue(new Date(initial.ends_at)) : '';
	const [options, setOptions] = useState<ReadonlyArray<string>>(initialOptions);
	const [multipleChoice, setMultipleChoice] = useState(initial?.multiple_choice ?? false);
	const [showVoters, setShowVoters] = useState(initial?.show_voters ?? false);
	const [deadline, setDeadline] = useState<DeadlineChoice>(initial?.ends_at ? 'custom' : 'none');
	const [customDeadline, setCustomDeadline] = useState(initialCustom);

	const endsAt = (): string | null => {
		if (deadline === 'none') return null;
		if (deadline === 'custom') {
			// Unchanged: keep the exact time (the input only shows minutes).
			if (initial?.ends_at && customDeadline === initialCustom) return initial.ends_at;
			const date = new Date(customDeadline);
			return Number.isNaN(date.getTime()) ? null : date.toISOString();
		}
		const preset = DEADLINE_PRESETS.find((entry) => entry.choice === deadline);
		return new Date(Date.now() + (preset?.ms ?? 0)).toISOString();
	};

	const labels = () => options.map((option) => option.trim());

	return {
		options,
		multipleChoice,
		showVoters,
		deadline,
		customDeadline,
		limits,
		setOption: (index, value) => setOptions((current) => current.map((option, i) => (i === index ? value : option))),
		addOption: () => setOptions((current) => (current.length >= limits.maxOptions ? current : [...current, ''])),
		removeOption: (index) =>
			setOptions((current) => (current.length <= limits.minOptions ? current : current.filter((_, i) => i !== index))),
		setMultipleChoice,
		setShowVoters,
		setDeadline: (choice) => {
			setDeadline(choice);
			if (choice === 'custom' && customDeadline === '') {
				setCustomDeadline(toLocalInputValue(new Date(Date.now() + 24 * HOUR_MS)));
			}
		},
		setCustomDeadline,
		problem: (i18n) => {
			const current = labels();
			const tooLong = current.find((label) => countCharacters(label) > limits.optionMaxLength);
			if (tooLong !== undefined) {
				return {message: i18n._(S.errorTooLong, {max: limits.optionMaxLength}), quiet: false};
			}
			const filled = current.filter((label) => label.length > 0);
			const distinct = new Set(filled.map((label) => label.toLocaleLowerCase()));
			if (distinct.size !== filled.length) return {message: i18n._(S.errorPollOptions), quiet: false};
			if (filled.length < current.length) return {message: i18n._(S.errorPollOptions), quiet: true};
			if (filled.length < limits.minOptions) {
				return {message: i18n._(S.pollNeedsOptions, {min: limits.minOptions}), quiet: true};
			}
			if (deadline === 'custom' && !(initial?.ends_at && customDeadline === initialCustom)) {
				const time = new Date(customDeadline).getTime();
				const now = Date.now();
				if (
					Number.isNaN(time) ||
					time < now + limits.minDurationSeconds * 1000 ||
					time > now + limits.maxDurationSeconds * 1000
				) {
					return {
						message: i18n._(S.pollDeadlineInvalid, {
							minutes: Math.round(limits.minDurationSeconds / 60),
							days: Math.round(limits.maxDurationSeconds / 86_400),
						}),
						quiet: false,
					};
				}
			}
			return null;
		},
		toInput: () => ({
			options: labels(),
			multiple_choice: multipleChoice,
			show_voters: showVoters,
			ends_at: endsAt(),
		}),
		reset: () => {
			setOptions(initialOptions);
			setMultipleChoice(initial?.multiple_choice ?? false);
			setShowVoters(initial?.show_voters ?? false);
			setDeadline(initial?.ends_at ? 'custom' : 'none');
			setCustomDeadline(initialCustom);
		},
		changed: () => {
			if (!initial) return true;
			const current = labels();
			return (
				current.length !== initial.options.length ||
				current.some((label, index) => label !== initial.options[index].label) ||
				multipleChoice !== initial.multiple_choice ||
				showVoters !== initial.show_voters ||
				endsAt() !== initial.ends_at
			);
		},
	};
}

export const SocialPollEditor = observer(({draft}: {draft: SocialPollDraft}) => {
	const {i18n} = useLingui();
	const problem = draft.problem(i18n);
	const now = Date.now();
	return (
		<div className={styles.pollEditor} data-flx="soverix-social.social-poll-editor.poll-editor">
			{draft.options.map((option, index) => (
				<div key={index} className={styles.pollEditorRow} data-flx="soverix-social.social-poll-editor.poll-editor-row">
					<input
						type="text"
						className={styles.input}
						value={option}
						maxLength={draft.limits.optionMaxLength * 2}
						placeholder={i18n._(S.pollOptionPlaceholder, {number: index + 1})}
						aria-label={i18n._(S.pollOptionPlaceholder, {number: index + 1})}
						onChange={(event) => draft.setOption(index, event.target.value)}
						data-flx="soverix-social.social-poll-editor.input.option"
					/>
					{draft.options.length > draft.limits.minOptions && (
						<button
							type="button"
							className={styles.iconButton}
							onClick={() => draft.removeOption(index)}
							aria-label={i18n._(S.pollRemoveOption)}
							title={i18n._(S.pollRemoveOption)}
							data-flx="soverix-social.social-poll-editor.icon-button.remove-option"
						>
							<XIcon size="1em" data-flx="soverix-social.social-poll-editor.x-icon" />
						</button>
					)}
				</div>
			))}
			{draft.options.length < draft.limits.maxOptions && (
				<button
					type="button"
					className={styles.linkButton}
					onClick={draft.addOption}
					data-flx="soverix-social.social-poll-editor.link-button.add-option"
				>
					<PlusIcon size="1em" data-flx="soverix-social.social-poll-editor.plus-icon" />
					{i18n._(S.pollAddOption)}
				</button>
			)}
			<label className={styles.checkboxLabel} data-flx="soverix-social.social-poll-editor.checkbox-label.multiple">
				<input
					type="checkbox"
					checked={draft.multipleChoice}
					onChange={(event) => draft.setMultipleChoice(event.target.checked)}
					data-flx="soverix-social.social-poll-editor.input.multiple"
				/>
				{i18n._(S.pollMultiple)}
			</label>
			<label className={styles.checkboxLabel} data-flx="soverix-social.social-poll-editor.checkbox-label.show-voters">
				<input
					type="checkbox"
					checked={draft.showVoters}
					onChange={(event) => draft.setShowVoters(event.target.checked)}
					data-flx="soverix-social.social-poll-editor.input.show-voters"
				/>
				{i18n._(S.pollShowVoters)}
			</label>
			<div
				className={styles.pollDeadline}
				role="radiogroup"
				aria-label={i18n._(S.pollDuration)}
				data-flx="soverix-social.social-poll-editor.poll-deadline"
			>
				<span className={styles.muted} data-flx="soverix-social.social-poll-editor.deadline-label">
					{i18n._(S.pollDuration)}
				</span>
				{DEADLINE_PRESETS.map((preset) => (
					<button
						key={preset.choice}
						type="button"
						role="radio"
						aria-checked={draft.deadline === preset.choice}
						className={clsx(styles.chip, draft.deadline === preset.choice && styles.chipActive)}
						onClick={() => draft.setDeadline(preset.choice)}
						data-flx="soverix-social.social-poll-editor.chip.deadline"
					>
						{i18n._(preset.label)}
					</button>
				))}
				{draft.deadline === 'custom' && (
					<input
						type="datetime-local"
						className={styles.input}
						value={draft.customDeadline}
						min={toLocalInputValue(new Date(now + draft.limits.minDurationSeconds * 1000))}
						max={toLocalInputValue(new Date(now + draft.limits.maxDurationSeconds * 1000))}
						onChange={(event) => draft.setCustomDeadline(event.target.value)}
						aria-label={i18n._(S.pollDurationCustom)}
						data-flx="soverix-social.social-poll-editor.input.custom-deadline"
					/>
				)}
			</div>
			{problem !== null && !problem.quiet && (
				<span className={styles.counterOver} role="alert" data-flx="soverix-social.social-poll-editor.problem">
					{problem.message}
				</span>
			)}
		</div>
	);
});
