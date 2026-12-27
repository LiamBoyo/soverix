// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_automation/Automation.module.css';
import {type AutomationTextKey, automationText} from '@app/features/soverix_automation/AutomationMessages';
import {withCaseReasonSamples} from '@app/features/soverix_automation/CaseReasons';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Button} from '@app/features/ui/button/Button';
import {Input} from '@app/features/ui/components/form/FormInput';
import {SOVERIX_CASE_MAX_REASONS, SOVERIX_CASE_REASON_MAX_LENGTH} from '@fluxer/constants/src/SoverixCaseConstants';
import {useLingui} from '@lingui/react';
import {CaretDownIcon, CaretUpIcon, type Icon, XIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

interface CaseReasonsEditorProps {
	reasons: ReadonlyArray<string>;
	disabled: boolean;
	onChange: (reasons: Array<string>) => void;
}

/** The ready reasons of the community, in the order in which the warning dialog offers them. */
export const CaseReasonsEditor: React.FC<CaseReasonsEditorProps> = observer(({reasons, disabled, onChange}) => {
	useLingui();
	const isFull = reasons.length >= SOVERIX_CASE_MAX_REASONS;
	const move = (from: number, to: number) => {
		const next = [...reasons];
		next.splice(to, 0, ...next.splice(from, 1));
		onChange(next);
	};
	return (
		<div className={styles.test} data-flx="soverix-automation.case-reasons-editor.section">
			<h3 className={styles.cardTitle} data-flx="soverix-automation.case-reasons-editor.title">
				{`${automationText('casesReasons')} (${reasons.length}/${SOVERIX_CASE_MAX_REASONS})`}
			</h3>
			<div className={styles.muted} data-flx="soverix-automation.case-reasons-editor.note">
				{automationText('casesReasonsNote')}
			</div>
			{reasons.map((reason, index) => {
				const act = (key: AutomationTextKey, ActionIcon: Icon, off: boolean, onClick: () => void) => (
					<Button
						variant="secondary"
						small
						square
						icon={<ActionIcon size={remFromPx(16)} data-flx="soverix-automation.case-reasons-editor.icon" />}
						aria-label={`${automationText(key)}: ${reason || index + 1}`}
						disabled={disabled || off}
						onClick={onClick}
						data-flx="soverix-automation.case-reasons-editor.action"
					/>
				);
				return (
					// The place in the list is what tells them apart while they are written.
					<div key={index} className={styles.reasonRow} data-flx="soverix-automation.case-reasons-editor.row">
						<Input
							aria-label={`${automationText('casesReasons')} ${index + 1}`}
							value={reason}
							onChange={(event) =>
								onChange(reasons.map((other, place) => (place === index ? event.target.value : other)))
							}
							maxLength={SOVERIX_CASE_REASON_MAX_LENGTH}
							disabled={disabled}
							data-flx="soverix-automation.case-reasons-editor.input"
						/>
						{act('casesReasonUp', CaretUpIcon, index === 0, () => move(index, index - 1))}
						{act('casesReasonDown', CaretDownIcon, index === reasons.length - 1, () => move(index, index + 1))}
						{act('casesReasonRemove', XIcon, false, () => onChange(reasons.filter((_, place) => place !== index)))}
					</div>
				);
			})}
			<div className={styles.row} data-flx="soverix-automation.case-reasons-editor.actions">
				<Button
					variant="secondary"
					small
					fitContent
					onClick={() => onChange([...reasons, ''])}
					disabled={disabled || isFull}
					data-flx="soverix-automation.case-reasons-editor.add"
				>
					{automationText('casesReasonAdd')}
				</Button>
				{withCaseReasonSamples(reasons).some((reason) => !reasons.includes(reason)) && (
					<Button
						variant="secondary"
						small
						fitContent
						onClick={() => onChange(withCaseReasonSamples(reasons))}
						disabled={disabled}
						data-flx="soverix-automation.case-reasons-editor.samples"
					>
						{automationText('casesReasonSamples')}
					</Button>
				)}
			</div>
		</div>
	);
});
