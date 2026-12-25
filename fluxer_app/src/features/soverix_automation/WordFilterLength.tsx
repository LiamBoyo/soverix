// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_automation/Automation.module.css';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {durationText} from '@app/features/soverix_automation/WordFilterDuration';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Input} from '@app/features/ui/components/form/FormInput';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useState} from 'react';

const UNIT_MINUTES = {minute: 1, hour: 60, day: 1440} as const;
type Unit = keyof typeof UNIT_MINUTES;

interface WordFilterLengthProps {
	label: string;
	minutes: number;
	min: number;
	max: number;
	/** From the smallest to the largest. */
	units: ReadonlyArray<Unit>;
	disabled: boolean;
	onChange: (minutes: number) => void;
}

/** A length of time in any whole number of its units. Only a valid length reaches the draft. */
export const WordFilterLength: React.FC<WordFilterLengthProps> = observer(
	({label, minutes, min, max, units, disabled, onChange}) => {
		useLingui();
		const largest = units.findLast((unit) => minutes % UNIT_MINUTES[unit] === 0) ?? units[0]!;
		const [chosen, setChosen] = useState<Unit>(largest);
		// What is typed while it is no valid length.
		const [typed, setTyped] = useState<string | null>(null);
		// The draft may have been reset to a length that the chosen unit cannot show.
		const unit = minutes % UNIT_MINUTES[chosen] === 0 ? chosen : largest;
		const toMinutes = (count: number, of: Unit) => Math.min(max, Math.max(min, count * UNIT_MINUTES[of]));
		const range = `${automationText('wordsLengthRange')} ${durationText(min)} – ${durationText(max)}`;
		return (
			<div className={styles.wordRow} data-flx="soverix-automation.word-filter-length.row">
				<div data-flx="soverix-automation.word-filter-length.count-field">
					<Input
						label={label}
						type="number"
						inputMode="numeric"
						min={Math.ceil(min / UNIT_MINUTES[unit])}
						max={Math.floor(max / UNIT_MINUTES[unit])}
						value={typed ?? String(minutes / UNIT_MINUTES[unit])}
						onChange={({target: {value}}) => {
							const count = Number(value);
							const valid = /^\d+$/u.test(value) && toMinutes(count, unit) === count * UNIT_MINUTES[unit];
							setTyped(valid ? null : value);
							if (valid) {
								setChosen(unit);
								onChange(count * UNIT_MINUTES[unit]);
							}
						}}
						// The nearest valid length, so what is shown is always what gets saved.
						onBlur={() => {
							if (typed === null) return;
							const count = Number.parseInt(typed, 10);
							setTyped(null);
							if (Number.isFinite(count)) onChange(toMinutes(count, unit));
						}}
						error={typed === null ? null : range}
						disabled={disabled}
						data-flx="soverix-automation.word-filter-length.count"
					/>
				</div>
				<div data-flx="soverix-automation.word-filter-length.unit-field">
					<Combobox
						label={automationText('wordsLengthUnit')}
						value={unit as string}
						options={units.map((name) => ({value: name as string, label: automationText(`wordsUnit_${name}s`)}))}
						onChange={(value) => {
							const next = value as Unit;
							const changed = toMinutes(minutes / UNIT_MINUTES[unit], next);
							setTyped(null);
							setChosen(next);
							onChange(changed);
						}}
						isSearchable={false}
						disabled={disabled}
						data-flx="soverix-automation.word-filter-length.unit"
					/>
				</div>
			</div>
		);
	},
);
