// SPDX-License-Identifier: AGPL-3.0-or-later

import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {splitSoverixMinutes} from '@fluxer/constants/src/SoverixWordFilterConstants';

/** 60 minutes, 6 hours, 7 days. */
export function durationText(minutes: number): string {
	const {count, unit} = splitSoverixMinutes(minutes);
	return `${count} ${automationText(count === 1 ? `wordsUnit_${unit}` : `wordsUnit_${unit}s`)}`;
}

const TIMEOUT_MINUTES = [1, 5, 10, 30, 60, 360, 720, 1440, 4320, 10080, 40320];
const WARNINGS = [2, 3, 4, 5, 10];
const HOURS = [1, 6, 12, 24, 72, 168];

/** The offered values, and the saved one when the API was given another. */
const withValue = (values: ReadonlyArray<number>, value: number | null) =>
	value === null || values.includes(value) ? values : [...values, value].sort((a, b) => a - b);

export const timeoutOptions = (value: number | null) =>
	withValue(TIMEOUT_MINUTES, value).map((minutes) => ({value: String(minutes), label: durationText(minutes)}));
export const warningOptions = (value: number) =>
	withValue(WARNINGS, value).map((count) => ({value: String(count), label: String(count)}));
export const hourOptions = (value: number) =>
	withValue(HOURS, value).map((hours) => ({value: String(hours), label: durationText(hours * 60)}));
