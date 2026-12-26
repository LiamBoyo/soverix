// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_automation/Automation.module.css';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import type {WordFilterDraft} from '@app/features/soverix_automation/WordFilterDraft';
import {timeoutOptions, warningOptions} from '@app/features/soverix_automation/WordFilterDuration';
import {WordFilterLength} from '@app/features/soverix_automation/WordFilterLength';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {
	SOVERIX_WORD_FILTER_TIMEOUT_MAX_MINUTES,
	SOVERIX_WORD_FILTER_WARNING_HOURS_MAX,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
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

interface WordFilterEscalationProps extends Omit<WordFilterSanctionsProps, 'draft'> {
	escalation: WordFilterDraft['escalation'];
}

/** When warnings become a timeout. The message protection shows the same settings: the warnings are counted together. */
export const WordFilterEscalation: React.FC<WordFilterEscalationProps> = observer(
	({escalation, canTimeOut, disabled, onChange}) => {
		useLingui();
		const locked = disabled || !canTimeOut;
		const patch = (values: Partial<WordFilterDraft['escalation']>) =>
			onChange((current) => ({...current, escalation: {...current.escalation, ...values}}));
		return (
			<>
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
							options={warningOptions()}
							onChange={(value) => patch({warnings: Number(value)})}
							isSearchable={false}
							disabled={locked}
							data-flx="soverix-automation.word-filter-sanctions.escalation-warnings"
						/>
						<WordFilterLength
							label={automationText('wordsEscalationHours')}
							minutes={escalation.hours * 60}
							min={60}
							max={SOVERIX_WORD_FILTER_WARNING_HOURS_MAX * 60}
							units={['hour', 'day']}
							disabled={locked}
							onChange={(minutes) => patch({hours: minutes / 60})}
							data-flx="soverix-automation.word-filter-sanctions.escalation-hours"
						/>
						<WordFilterLength
							label={automationText('wordsEscalationTimeout')}
							minutes={escalation.timeout_minutes}
							min={1}
							max={SOVERIX_WORD_FILTER_TIMEOUT_MAX_MINUTES}
							units={['minute', 'hour', 'day']}
							disabled={locked}
							onChange={(timeout_minutes) => patch({timeout_minutes})}
							data-flx="soverix-automation.word-filter-sanctions.escalation-timeout"
						/>
						<div className={styles.muted} data-flx="soverix-automation.word-filter-sanctions.escalation-running">
							{automationText('wordsEscalationRunning')}
						</div>
					</>
				)}
			</>
		);
	},
);

/** How long a timeout is, and when warnings become one. */
export const WordFilterSanctions: React.FC<WordFilterSanctionsProps> = observer(
	({draft, canTimeOut, disabled, onChange}) => {
		useLingui();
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
					disabled={disabled || !canTimeOut}
					data-flx="soverix-automation.word-filter-sanctions.timeout"
				/>
				<WordFilterEscalation
					escalation={draft.escalation}
					canTimeOut={canTimeOut}
					disabled={disabled}
					onChange={onChange}
					data-flx="soverix-automation.word-filter-sanctions.escalation-settings"
				/>
			</div>
		);
	},
);
