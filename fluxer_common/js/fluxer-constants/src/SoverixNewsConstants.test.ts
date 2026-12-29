// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	formatSoverixTag,
	hasSoverixVersion,
	parseSoverixVersion,
	SOVERIX_NEWS_COLORS,
	soverixNewsColorOf,
} from '@fluxer/constants/src/SoverixNewsConstants';
import {describe, expect, test} from 'vitest';

describe('Soverix versions', () => {
	test.each([
		['20261229.3', '20261229.3'],
		['2026.1229.3', '20261229.3'],
		['2027.105.1', '20270105.1'],
		['2026.1128.0', '20261128.0'],
	])('%s is %s', (text, tag) => {
		expect(formatSoverixTag(parseSoverixVersion(text)!)).toBe(tag);
	});
	test.each(['dev', '', '1.2.3', '20261229', '20261229.3-canary', null, undefined])('%s is no release', (text) => {
		expect(parseSoverixVersion(text)).toBeNull();
	});
	test('compares numbers, across both spellings and the end of the year', () => {
		expect(hasSoverixVersion('20261229.10', '20261229.9')).toBe(true);
		expect(hasSoverixVersion('2026.1229.9', '20261229.10')).toBe(false);
		expect(hasSoverixVersion('2027.105.1', '20261231.4')).toBe(true);
		expect(hasSoverixVersion('20261229.3', '20261229.3')).toBe(true);
		expect(hasSoverixVersion('20261228.9', '20261229.1')).toBe(false);
	});
	test('an unknown client only gets what has no minimum', () => {
		expect(hasSoverixVersion('dev', null)).toBe(true);
		expect(hasSoverixVersion(undefined, null)).toBe(true);
		expect(hasSoverixVersion('dev', '20261229.1')).toBe(false);
	});
});

describe('Soverix news colors', () => {
	const luminance = (hex: string) => {
		const [r, g, b] = [1, 3, 5]
			.map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
			.map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
		return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
	};
	const contrast = (a: string, b: string) => {
		const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
		return (high! + 0.05) / (low! + 0.05);
	};
	// Darker, or lighter, than every background of the window, so the real contrast is higher.
	test.each(Object.entries(SOVERIX_NEWS_COLORS))('%s is readable in both themes', (_key, {light, dark}) => {
		expect(contrast(light, '#e8e9ee')).toBeGreaterThanOrEqual(4.5);
		expect(contrast(dark, '#36363f')).toBeGreaterThanOrEqual(4.5);
	});
	test('only a custom section has its own color', () => {
		expect(soverixNewsColorOf({type: 'custom', color: 'teal'})).toBe('teal');
		expect(soverixNewsColorOf({type: 'custom', color: null})).toBe('violet');
		expect(soverixNewsColorOf({type: 'fixed', color: 'teal'})).toBe('amber');
	});
});
