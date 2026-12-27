// SPDX-License-Identifier: AGPL-3.0-or-later

const SOVERIX_HELP_ARTICLES_URL = 'https://help.soverix.chat/articles';

/**
 * Upstream help article slug -> article in the Soverix help center. Null: there is no such article, so the app shows no
 * link. A slug that is missing here shows no link either; add it once its article is out.
 */
const SOVERIX_HELP_ARTICLES: ReadonlyMap<string, string | null> = new Map([
	['attachment-expiry', 'attachment-expiry'],
	['change-date-of-birth', 'minimum-age'],
	['favorites', null],
	['mature-content', 'mature-content'],
	['new-voice-system', 'voice-problems'],
	['translate-fluxer', null],
	['verification-and-explore', null],
	['why-date-of-birth', 'minimum-age'],
	['why-plutonium', 'soverix-core'],
]);

export function resolveSoverixHelpArticleUrl(slug: string): string | null {
	const article = SOVERIX_HELP_ARTICLES.get(slug);
	return article ? `${SOVERIX_HELP_ARTICLES_URL}/${article}` : null;
}
