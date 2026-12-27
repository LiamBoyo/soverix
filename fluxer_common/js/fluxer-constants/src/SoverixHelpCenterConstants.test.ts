// SPDX-License-Identifier: AGPL-3.0-or-later

import {resolveSoverixHelpArticleUrl} from '@fluxer/constants/src/SoverixHelpCenterConstants';
import {describe, expect, it} from 'vitest';

describe('resolveSoverixHelpArticleUrl', () => {
	it.each([
		['attachment-expiry', 'attachment-expiry'],
		['change-date-of-birth', 'minimum-age'],
		['mature-content', 'mature-content'],
		['new-voice-system', 'voice-problems'],
		['why-date-of-birth', 'minimum-age'],
		['why-plutonium', 'soverix-core'],
	])('links %s to the %s article', (slug, article) => {
		expect(resolveSoverixHelpArticleUrl(slug)).toBe(`https://help.soverix.chat/articles/${article}`);
	});

	it.each(['favorites', 'translate-fluxer', 'verification-and-explore', 'visionary'])(
		'gives no link for %s, which has no article',
		(slug) => {
			expect(resolveSoverixHelpArticleUrl(slug)).toBeNull();
		},
	);

	it.each(['', 'an-article-upstream-adds-later', 'constructor', '__proto__'])(
		'gives no link for the unknown slug "%s"',
		(slug) => {
			expect(resolveSoverixHelpArticleUrl(slug)).toBeNull();
		},
	);
});
