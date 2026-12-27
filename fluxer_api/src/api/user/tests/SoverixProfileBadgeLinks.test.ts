// SPDX-License-Identifier: AGPL-3.0-or-later

import {buildProfileBadges} from '@app/api/user/profile_badges/ProfileBadgeBuilder';
import {UserFlags, type UserPremiumType, UserPremiumTypes} from '@fluxer/constants/src/UserConstants';
import {describe, expect, test} from 'vitest';

const MARKETING_URL = 'https://help.soverix.example';
const EVERY_FLAG = Object.values(UserFlags).reduce((all, flag) => all | flag, 0n);

function selfHostedBadges(premiumType: UserPremiumType) {
	return buildProfileBadges({
		user: {
			flags: EVERY_FLAG,
			premiumFlags: 0,
			premiumType,
			premiumSince: new Date('2026-10-15T12:00:00Z'),
			premiumLifetimeSequence: 1,
			badgeIds: new Set(),
			hiddenProfileBadges: new Set(),
		},
		operatorPass: {since: new Date('2026-10-15T12:00:00Z'), count: 2},
		locale: 'en-US',
		environment: {
			selfHosted: true,
			premiumTieringActive: true,
			productName: 'Soverix',
			premiumName: 'Core',
			premiumInfoUrl: 'https://web.soverix.example/channels/@premium',
			marketingUrl: MARKETING_URL,
			mediaUrl: 'https://media.soverix.example',
			customBadges: [],
			builtInImages: {},
		},
	});
}

describe('profile badge links on Soverix', () => {
	// The help center has no article about Visionary, and upstream links those two badges to one.
	test.each([
		['lifetime', UserPremiumTypes.LIFETIME],
		['subscription', UserPremiumTypes.SUBSCRIPTION],
	])('no badge of a %s account links to a page of the marketing site', (_name, premiumType) => {
		const badges = selfHostedBadges(premiumType);
		expect(badges.map((badge) => badge.kind)).toEqual(['staff', 'premium']);
		expect(badges.filter((badge) => badge.href?.startsWith(MARKETING_URL))).toEqual([]);
	});
});
