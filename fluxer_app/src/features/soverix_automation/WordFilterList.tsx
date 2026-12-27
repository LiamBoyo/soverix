// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_automation/Automation.module.css';
import {type AutomationTextKey, automationText} from '@app/features/soverix_automation/AutomationMessages';
import {
	newWordId,
	type ParsedWords,
	parseWords,
	type WordFilterDraft,
} from '@app/features/soverix_automation/WordFilterDraft';
import {timeoutOptions} from '@app/features/soverix_automation/WordFilterDuration';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Button} from '@app/features/ui/button/Button';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Input, Textarea} from '@app/features/ui/components/form/FormInput';
import {
	SOVERIX_WORD_FILTER_ACTIONS,
	SOVERIX_WORD_FILTER_MAX_ALLOWED,
	SOVERIX_WORD_FILTER_MAX_ENTRIES,
	SOVERIX_WORD_FILTER_MODES,
	type SoverixWordFilterAction,
	type SoverixWordFilterMode,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {SoverixWordFilterEntry} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {useLingui} from '@lingui/react';
import {XIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useState} from 'react';

const PAGE = 50;
const DEFAULT_ACTION = 'default';

interface WordFilterListProps {
	draft: WordFilterDraft;
	disabled: boolean;
	onChange: (update: (draft: WordFilterDraft) => WordFilterDraft) => void;
}

const modeOptions = () =>
	SOVERIX_WORD_FILTER_MODES.map((mode) => ({value: mode as string, label: automationText(`wordsMode_${mode}`)}));
/** `timeout`: whether to offer it, only who can time out members may choose it. */
export const actionOptions = (timeout: boolean) =>
	SOVERIX_WORD_FILTER_ACTIONS.filter((action) => timeout || action !== 'timeout').map((action) => ({
		value: action as string,
		label: automationText(`wordsAction_${action}`),
	}));
/** The default is spelled out: an action of its own is stronger than what is chosen for all words. */
const entryActionOptions = (timeout: boolean, byDefault: SoverixWordFilterAction) => [
	{
		value: DEFAULT_ACTION,
		label: `${automationText('wordsAction_default')} (${automationText(`wordsAction_${byDefault}`)})`,
	},
	...actionOptions(timeout),
];
const entryTimeoutOptions = (value: number | null) => [
	{value: DEFAULT_ACTION, label: automationText('wordsTimeoutDefault')},
	...timeoutOptions(value),
];
const toTimeout = (value: string) => (value === DEFAULT_ACTION ? null : Number(value));
const toAction = (value: string) => (value === DEFAULT_ACTION ? null : (value as SoverixWordFilterAction));

interface AddWordsProps {
	label: string;
	disabled: boolean;
	/** Returns what was done with the text. */
	onAdd: (text: string) => ParsedWords;
	placeholder?: string;
	/** Why a text can be refused. */
	refused?: AutomationTextKey;
	children?: React.ReactNode;
}

export const AddWords: React.FC<AddWordsProps> = observer(
	({label, disabled, onAdd, placeholder, refused = 'wordsRefused', children}) => {
		useLingui();
		const [text, setText] = useState('');
		const [result, setResult] = useState<ParsedWords | null>(null);
		const add = () => {
			const parsed = onAdd(text);
			setResult(parsed);
			// What was refused stays, so it can be corrected.
			setText(parsed.refused.join('\n'));
		};
		return (
			<>
				<Textarea
					label={label}
					value={text}
					onChange={(event) => setText(event.target.value)}
					placeholder={placeholder ?? automationText('wordsAddPlaceholder')}
					minRows={2}
					maxRows={8}
					disabled={disabled}
					data-flx="soverix-automation.word-filter-list.add-text"
				/>
				{children}
				<div className={styles.row} data-flx="soverix-automation.word-filter-list.add-row">
					<Button
						variant="secondary"
						small
						fitContent
						onClick={add}
						disabled={disabled || text.trim() === ''}
						data-flx="soverix-automation.word-filter-list.add"
					>
						{automationText('wordsAddButton')}
					</Button>
					{result && (
						<span className={styles.muted} role="status" data-flx="soverix-automation.word-filter-list.add-result">
							{[
								`${automationText('wordsAdded')} ${result.words.length}`,
								...(result.skipped > 0 ? [`${automationText('wordsSkipped')} ${result.skipped}`] : []),
							].join(' · ')}
						</span>
					)}
				</div>
				{result && result.refused.length > 0 && (
					<div className={styles.error} role="alert" data-flx="soverix-automation.word-filter-list.add-refused">
						{`${automationText(refused)} ${result.refused.length}`}
					</div>
				)}
			</>
		);
	},
);

export const WordFilterList: React.FC<WordFilterListProps & {canTimeOut: boolean}> = observer(
	({draft, canTimeOut, disabled, onChange}) => {
		useLingui();
		const [mode, setMode] = useState<SoverixWordFilterMode>('word');
		const [action, setAction] = useState(DEFAULT_ACTION);
		const [minutes, setMinutes] = useState<number | null>(null);
		const [search, setSearch] = useState('');
		const [limit, setLimit] = useState(PAGE);
		const wanted = search.trim().toLowerCase();
		const found = draft.entries.filter(({text}) => text.toLowerCase().includes(wanted));
		const add = (text: string) => {
			const parsed = parseWords(text, draft.entries, mode, SOVERIX_WORD_FILTER_MAX_ENTRIES);
			const entries = parsed.words.map((word) => ({
				id: newWordId(),
				text: word,
				mode,
				action: toAction(action),
				timeout_minutes: action === 'timeout' ? minutes : null,
			}));
			if (entries.length > 0) onChange((current) => ({...current, entries: [...entries, ...current.entries]}));
			return parsed;
		};
		const change = (id: string, patch: Partial<Pick<SoverixWordFilterEntry, 'mode' | 'action' | 'timeout_minutes'>>) =>
			onChange((current) => ({
				...current,
				entries: current.entries.map((entry) => (entry.id === id ? {...entry, ...patch} : entry)),
			}));
		return (
			<div className={styles.test} data-flx="soverix-automation.word-filter-list.section">
				<h3 className={styles.cardTitle} data-flx="soverix-automation.word-filter-list.title">
					{`${automationText('wordsList')} (${draft.entries.length}/${SOVERIX_WORD_FILTER_MAX_ENTRIES})`}
				</h3>
				<AddWords
					label={automationText('wordsAdd')}
					disabled={disabled}
					onAdd={add}
					data-flx="soverix-automation.word-filter-list.add-words"
				>
					<div className={styles.wordRow} data-flx="soverix-automation.word-filter-list.add-options">
						<Combobox
							value={mode as string}
							options={modeOptions()}
							onChange={(value) => setMode(value as SoverixWordFilterMode)}
							aria-label={automationText('wordsMode')}
							isSearchable={false}
							disabled={disabled}
							data-flx="soverix-automation.word-filter-list.add-mode"
						/>
						<Combobox
							value={action}
							options={entryActionOptions(canTimeOut, draft.action)}
							onChange={setAction}
							aria-label={automationText('wordsDefaultAction')}
							isSearchable={false}
							disabled={disabled}
							data-flx="soverix-automation.word-filter-list.add-action"
						/>
						{action === 'timeout' && (
							<Combobox
								value={minutes === null ? DEFAULT_ACTION : String(minutes)}
								options={entryTimeoutOptions(minutes)}
								onChange={(value) => setMinutes(toTimeout(value))}
								aria-label={automationText('wordsTimeoutLength')}
								isSearchable={false}
								disabled={disabled}
								data-flx="soverix-automation.word-filter-list.add-timeout"
							/>
						)}
					</div>
					<div className={styles.muted} data-flx="soverix-automation.word-filter-list.mode-note">
						{automationText(`wordsModeNote_${mode}`)}
					</div>
				</AddWords>
				{draft.entries.length === 0 ? (
					<div className={styles.muted} data-flx="soverix-automation.word-filter-list.empty">
						{automationText('wordsEmpty')}
					</div>
				) : (
					<Input
						value={search}
						onChange={(event) => {
							setSearch(event.target.value);
							setLimit(PAGE);
						}}
						placeholder={automationText('wordsSearch')}
						aria-label={automationText('wordsSearch')}
						data-flx="soverix-automation.word-filter-list.search"
					/>
				)}
				{draft.entries.length > 0 && found.length === 0 && (
					<div className={styles.muted} role="status" data-flx="soverix-automation.word-filter-list.no-result">
						{automationText('wordsNoResult')}
					</div>
				)}
				{found.slice(0, limit).map((entry) => (
					<div key={entry.id} className={styles.wordRow} data-flx="soverix-automation.word-filter-list.entry">
						<span className={styles.word} data-flx="soverix-automation.word-filter-list.entry-text">
							{entry.text}
						</span>
						<Combobox
							value={entry.mode as string}
							options={modeOptions()}
							onChange={(value) => change(entry.id, {mode: value as SoverixWordFilterMode})}
							aria-label={`${automationText('wordsMode')}: ${entry.text}`}
							isSearchable={false}
							density="compact"
							disabled={disabled}
							data-flx="soverix-automation.word-filter-list.entry-mode"
						/>
						<Combobox
							value={(entry.action ?? DEFAULT_ACTION) as string}
							options={entryActionOptions(canTimeOut || entry.action === 'timeout', draft.action)}
							onChange={(value) => change(entry.id, {action: toAction(value)})}
							aria-label={`${automationText('wordsDefaultAction')}: ${entry.text}`}
							isSearchable={false}
							density="compact"
							disabled={disabled}
							data-flx="soverix-automation.word-filter-list.entry-action"
						/>
						{entry.action === 'timeout' && (
							<Combobox
								value={entry.timeout_minutes === null ? DEFAULT_ACTION : String(entry.timeout_minutes)}
								options={entryTimeoutOptions(entry.timeout_minutes)}
								onChange={(value) => change(entry.id, {timeout_minutes: toTimeout(value)})}
								aria-label={`${automationText('wordsTimeoutLength')}: ${entry.text}`}
								isSearchable={false}
								density="compact"
								disabled={disabled || !canTimeOut}
								data-flx="soverix-automation.word-filter-list.entry-timeout"
							/>
						)}
						<Button
							variant="secondary"
							small
							fitContent
							aria-label={`${automationText('wordsRemove')}: ${entry.text}`}
							onClick={() =>
								onChange((current) => ({...current, entries: current.entries.filter(({id}) => id !== entry.id)}))
							}
							disabled={disabled}
							data-flx="soverix-automation.word-filter-list.entry-remove"
						>
							<XIcon size={remFromPx(16)} data-flx="soverix-automation.word-filter-list.entry-remove-icon" />
						</Button>
					</div>
				))}
				{found.length > limit && (
					<Button
						variant="secondary"
						small
						fitContent
						onClick={() => setLimit(limit + PAGE)}
						data-flx="soverix-automation.word-filter-list.more"
					>
						{`${automationText('wordsMore')} (${found.length - limit})`}
					</Button>
				)}
			</div>
		);
	},
);

interface ChipsProps {
	/** `fixed`: the reader may not remove it. */
	items: ReadonlyArray<{id: string; label: string; fixed?: boolean}>;
	disabled: boolean;
	onRemove: (id: string) => void;
}

export const WordFilterChips: React.FC<ChipsProps> = observer(({items, disabled, onRemove}) => {
	useLingui();
	if (items.length === 0) return null;
	return (
		<div className={styles.row} data-flx="soverix-automation.word-filter-list.chips">
			{items.map(({id, label, fixed}) => (
				<Button
					key={id}
					variant="secondary"
					small
					fitContent
					aria-label={`${automationText('wordsRemove')}: ${label}`}
					rightIcon={<XIcon size={remFromPx(14)} data-flx="soverix-automation.word-filter-list.chip-icon" />}
					onClick={() => onRemove(id)}
					disabled={disabled || fixed}
					data-flx="soverix-automation.word-filter-list.chip"
				>
					{label}
				</Button>
			))}
		</div>
	);
});

export const WordFilterAllowed: React.FC<WordFilterListProps> = observer(({draft, disabled, onChange}) => {
	useLingui();
	const add = (text: string) => {
		const parsed = parseWords(text, draft.allowed, 'word', SOVERIX_WORD_FILTER_MAX_ALLOWED);
		const allowed = parsed.words.map((word) => ({id: newWordId(), text: word}));
		if (allowed.length > 0) onChange((current) => ({...current, allowed: [...current.allowed, ...allowed]}));
		return parsed;
	};
	return (
		<div className={styles.test} data-flx="soverix-automation.word-filter-list.allowed-section">
			<h3 className={styles.cardTitle} data-flx="soverix-automation.word-filter-list.allowed-title">
				{automationText('wordsAllowed')}
			</h3>
			<div className={styles.muted} data-flx="soverix-automation.word-filter-list.allowed-note">
				{automationText('wordsAllowedNote')}
			</div>
			<AddWords
				label={automationText('wordsAdd')}
				disabled={disabled}
				onAdd={add}
				data-flx="soverix-automation.word-filter-list.allowed-add"
			/>
			<WordFilterChips
				items={draft.allowed.map(({id, text}) => ({id, label: text}))}
				disabled={disabled}
				onRemove={(id) =>
					onChange((current) => ({...current, allowed: current.allowed.filter((word) => word.id !== id)}))
				}
				data-flx="soverix-automation.word-filter-list.allowed-chips"
			/>
		</div>
	);
});
