// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_automation/Automation.module.css';
import {type AutomationTextKey, automationText} from '@app/features/soverix_automation/AutomationMessages';
import {
	newProtectionEntry,
	type ProtectionDraft,
	type ProtectionList,
	parseProtectionEntries,
} from '@app/features/soverix_automation/ProtectionDraft';
import {AddWords, actionOptions, WordFilterChips} from '@app/features/soverix_automation/WordFilterList';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Input} from '@app/features/ui/components/form/FormInput';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {
	SOVERIX_PROTECTION_BOUNDS,
	SOVERIX_PROTECTION_MAX_DOMAINS,
	SOVERIX_PROTECTION_MAX_PARTNERS,
	type SoverixProtectionNumber,
	type SoverixProtectionRule,
} from '@fluxer/constants/src/SoverixProtectionConstants';
import type {SoverixWordFilterAction} from '@fluxer/constants/src/SoverixWordFilterConstants';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useState} from 'react';

interface ProtectionPartProps {
	draft: ProtectionDraft;
	disabled: boolean;
	onChange: (update: (draft: ProtectionDraft) => ProtectionDraft) => void;
}

interface ProtectionRuleCardProps extends ProtectionPartProps {
	rule: SoverixProtectionRule;
	/** Whether the user can time out members. */
	canTimeOut: boolean;
	/** The settings of its own, shown while the rule is on. */
	children?: React.ReactNode;
}

/** The switch and the action of a rule. */
export const ProtectionRuleCard: React.FC<ProtectionRuleCardProps> = observer(
	({rule, draft, canTimeOut, disabled, onChange, children}) => {
		useLingui();
		const {enabled, action} = draft[rule];
		const patch = (values: {enabled?: boolean; action?: SoverixWordFilterAction}) =>
			onChange((current) => ({...current, [rule]: {...current[rule], ...values}}));
		return (
			<div className={styles.test} data-flx="soverix-automation.protection-rules.card">
				<Switch
					label={automationText(`protectionRule_${rule}`)}
					description={automationText(`protectionNote_${rule}`)}
					value={enabled}
					onChange={(value) => patch({enabled: value})}
					disabled={disabled}
					data-flx="soverix-automation.protection-rules.enable"
				/>
				{enabled && (
					<>
						{children}
						<Combobox
							label={automationText('protectionAction')}
							value={action as string}
							options={actionOptions(canTimeOut || action === 'timeout')}
							onChange={(value) => patch({action: value as SoverixWordFilterAction})}
							isSearchable={false}
							disabled={disabled}
							data-flx="soverix-automation.protection-rules.action"
						/>
					</>
				)}
			</div>
		);
	},
);

interface ProtectionNumberProps {
	/** Also names the text of its label. */
	name: SoverixProtectionNumber;
	value: number;
	disabled: boolean;
	onChange: (value: number) => void;
}

/** A number of a spam rule. Only a valid one reaches the draft. */
export const ProtectionNumber: React.FC<ProtectionNumberProps> = observer(({name, value, disabled, onChange}) => {
	useLingui();
	const {min, max} = SOVERIX_PROTECTION_BOUNDS[name];
	// What is typed while it is no valid number.
	const [typed, setTyped] = useState<string | null>(null);
	return (
		<div data-flx="soverix-automation.protection-rules.number-field">
			<Input
				label={automationText(`protection_${name}`)}
				type="number"
				inputMode="numeric"
				min={min}
				max={max}
				value={typed ?? String(value)}
				onChange={({target: {value: next}}) => {
					const valid = /^\d+$/u.test(next) && Number(next) >= min && Number(next) <= max;
					setTyped(valid ? null : next);
					if (valid) onChange(Number(next));
				}}
				// The nearest valid number, so what is shown is always what gets saved.
				onBlur={() => {
					if (typed === null) return;
					const next = Number.parseInt(typed, 10);
					setTyped(null);
					if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)));
				}}
				error={typed === null ? null : `${automationText('wordsLengthRange')} ${min} – ${max}`}
				disabled={disabled}
				data-flx="soverix-automation.protection-rules.number"
			/>
		</div>
	);
});

const LISTS: Readonly<
	Record<ProtectionList, {title: AutomationTextKey; note: AutomationTextKey; example: string; max: number}>
> = {
	blocked: {
		title: 'protectionBlocked',
		note: 'protectionBlockedNote',
		example: 'example.com',
		max: SOVERIX_PROTECTION_MAX_DOMAINS,
	},
	allowed: {
		title: 'protectionAllowed',
		note: 'protectionAllowedNote',
		example: 'example.com',
		max: SOVERIX_PROTECTION_MAX_DOMAINS,
	},
	partners: {
		title: 'protectionPartners',
		note: 'protectionPartnersNote',
		example: 'https://soverix.gg/…',
		max: SOVERIX_PROTECTION_MAX_PARTNERS,
	},
};

/** Sites or partner communities. */
export const ProtectionEntries: React.FC<ProtectionPartProps & {list: ProtectionList}> = observer(
	({list, draft, disabled, onChange}) => {
		useLingui();
		const {title, note, example, max} = LISTS[list];
		const entries = draft[list];
		const add = (text: string) => {
			const parsed = parseProtectionEntries(text, entries, max);
			const added = parsed.words.map(newProtectionEntry);
			if (added.length > 0) onChange((current) => ({...current, [list]: [...current[list], ...added]}));
			return parsed;
		};
		return (
			<>
				<div className={styles.muted} data-flx="soverix-automation.protection-rules.entries-note">
					{automationText(note)}
				</div>
				<AddWords
					label={`${automationText(title)} (${entries.length}/${max})`}
					placeholder={example}
					refused="protectionRefused"
					disabled={disabled}
					onAdd={add}
					data-flx="soverix-automation.protection-rules.entries-add"
				/>
				<WordFilterChips
					items={entries}
					disabled={disabled}
					onRemove={(id) =>
						onChange((current) => ({...current, [list]: current[list].filter((entry) => entry.id !== id)}))
					}
					data-flx="soverix-automation.protection-rules.entries-chips"
				/>
			</>
		);
	},
);
