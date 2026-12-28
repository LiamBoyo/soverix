// SPDX-License-Identifier: AGPL-3.0-or-later

import {isSoverixReservedName} from '@app/api/soverix_names/SoverixReservedNames';
import {describe, expect, test} from 'vitest';

describe('The reserved name Sovi', () => {
	test.each([
		'Sovi',
		'SOVI',
		'S\u00f6vi',
		'S0vi',
		'Sov1',
		'5ovi',
		'S.o.v.i',
		'S o v i',
		'S.ovi',
		'Sovi Bot',
		'SoviBot',
		'sovi_bot',
		'Sovi123',
		'Sovii',
		"Sovi's helper",
		'[Sovi]',
		'Sovi (AUTO)',
		'Official Sovi',
		'OfficialSovi',
		'So\u200bvi',
		'S\u043evi',
		'\u0405\u043ev\u0456',
		'\uff33\uff4f\uff56\uff49',
		'\u{1d54a}\u{1d560}\u{1d567}\u{1d55a}',
	])('refuses %s', (name) => {
		expect(isSoverixReservedName(name)).toBe(true);
	});

	test.each([
		'',
		'Soviet',
		'Soviet Union',
		'Sovinist',
		'Sovich',
		'Kis ovi',
		'Olvas\u00f3vil\u00e1g',
		'J\u00f3sovics',
		'Soverix',
		'Sov\u00e1ny',
		'so viele',
		'So Vibes',
		'Lasso Vince',
		'Osovik',
		'Sovint',
		'\u0421\u043e\u0432\u0435\u0442',
	])('allows %s', (name) => {
		expect(isSoverixReservedName(name)).toBe(false);
	});
});
