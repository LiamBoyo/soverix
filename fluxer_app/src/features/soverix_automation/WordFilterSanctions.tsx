// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_automation/Automation.module.css';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import type {WordFilterDraft} from '@app/features/soverix_automation/WordFilterDraft';
import {hourOptions, timeoutOptions, warningOptions} from '@app/features/soverix_automation/WordFilterDuration';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

interface WordFilterSanctionsProps {
	draft: WordFilterDraft;
	/** Whether the user can time out members. */
	canTimeOut: boolean;
	disabled: boolean;
	onChange: (update: (draft: WordFilterDraft) => WordFilterDraft) => void;
}

/** How long a timeout is, and when warnings become one. */
export const WordFilterSanctions: React.FC<WordFilterSanctionsProps> = observer(
	({draft, canTimeOut, disabled, onChange}) => {
		useLingui();
		const {escalation} = draft;
		const locked = disabled || !canTimeOut;
		const patch = (values: Partial<WordFilterDraft['escalation']>) =>
			onChange((current) => ({...current, escalation: {...current.escalation, ...values}}));
		return (
			<div className={styles.test} data-flx="soverix-automation.word-filter-sanctions.section">
				<h3 className={styles.cardTitle} data-flx="soverix-automation.word-filter-sanctions.title">
					{automationText('wordsSanctions')}
				</h3>
				<div className={styles.muted} data-flx="soverix-automation.word-filter-sanctions.note">
					{automationText('wordsSanctionsNote')}
				</div>
				{!canTimeOut && (
					<div className={styles.notice} role="note" data-flx="soverix-automation.word-filter-sanctions.locked">
						{automationText('wordsTimeoutLocked')}
					</div>
				)}
				<Combobox
					label={automationText('wordsTimeoutLength')}
					value={String(draft.timeout_minutes)}
					options={timeoutOptions(draft.timeout_minutes)}
					onChange={(value) => onChange((current) => ({...current, timeout_minutes: Number(value)}))}
					isSearchable={false}
					disabled={locked}
					data-flx="soverix-automation.word-filter-sanctions.timeout"
				/>
				<Switch
					label={automationText('wordsEscalation')}
					description={automationText('wordsEscalationNote')}
					value={escalation.enabled}
					onChange={(enabled) => patch({enabled})}
					// Without the permission it can still be turned off.
					disabled={disabled || (!canTimeOut && !escalation.enabled)}
					data-flx="soverix-automation.word-filter-sanctions.escalation"
				/>
				{escalation.enabled && (
					<>
						<Combobox
							label={automationText('wordsEscalationWarnings')}
							value={String(escalation.warnings)}
							options={warningOptions(escalation.warnings)}
							onChange={(value) => patch({warnings: Number(value)})}
							isSearchable={false}
							disabled={locked}
							data-flx="soverix-automation.word-filter-sanctions.escalation-warnings"
						/>
						<Combobox
							label={automationText('wordsEscalationHours')}
							value={String(escalation.hours)}
							options={hourOptions(escalation.hours)}
							onChange={(value) => patch({hours: Number(value)})}
							isSearchable={false}
							disabled={locked}
							data-flx="soverix-automation.word-filter-sanctions.escalation-hours"
						/>
						<Combobox
							label={automationText('wordsEscalationTimeout')}
							value={String(escalation.timeout_minutes)}
							options={timeoutOptions(escalation.timeout_minutes)}
							onChange={(value) => patch({timeout_minutes: Number(value)})}
							isSearchable={false}
							disabled={locked}
							data-flx="soverix-automation.word-filter-sanctions.escalation-timeout"
						/>
					</>
				)}
			</div>
		);
	},
);
