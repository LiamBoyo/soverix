// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {createMessageResponseDataService} from '@app/api/channel/services/message/MessageResponseDataService';
import {contentModerationService, type ModerationContext} from '@app/api/infrastructure/ContentModerationService';
import {phraseBlocklistCache} from '@app/api/middleware/PhraseBlocklistCache';
import {urlBlocklistCache} from '@app/api/middleware/UrlBlocklistCache';
import {isSoverixTeamTitleRefused} from '@app/api/soverix_names/SoverixNameHooks';
import {
	homeLinkNotHttpsError,
	homeProfileOtherSiteError,
	homeTitleReservedError,
} from '@app/api/soverix_server_home/SoverixServerHomeErrors';
import {isSoverixHomeSiteUrl, parseSoverixHomeUrl} from '@fluxer/constants/src/SoverixServerHomeRules';
import {MESSAGE_MARKDOWN_PARSER_FLAGS} from '@fluxer/markdown_parser/ts/ParserFlags';
import {resolveLinkUrl} from '@fluxer/markdown_parser/ts/ResolveLinkUrl';
import type {SoverixHomeLink, SoverixHomeProfile} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';

/* What people write on the page: only https links, and nothing the instance forbids (Phrase Bans, blocked sites). */

/** Any address with a scheme, also where the client would make no link of it. */
const SCHEME = /[a-z][a-z\d+.-]*:\/\/\S*/giu;
const HTTPS = /^https:\/\//iu;

const context = (guildId: GuildID, userId: UserID): ModerationContext => ({
	userId,
	guildId,
	channelId: null,
	messageId: null,
	surface: 'message_content',
});

/** Throws when it is no plain https address, or when the instance forbids it. */
function checkUrl(guildId: GuildID, userId: UserID, text: string): URL {
	const url = parseSoverixHomeUrl(text);
	if (!url) throw homeLinkNotHttpsError(text);
	const scan = context(guildId, userId);
	contentModerationService.scanText(url.href, scan);
	contentModerationService.scanUrl(url.href, scan);
	return url;
}

export async function assertSoverixHomeNoticeAllowed(guildId: GuildID, userId: UserID, text: string): Promise<void> {
	if (!text) return;
	contentModerationService.scanText(text, context(guildId, userId));
	for (const [address] of text.matchAll(SCHEME)) {
		if (!HTTPS.test(address)) throw homeLinkNotHttpsError(address);
	}
	// The parser of the client knows every other kind too: mailto, phone numbers, app links.
	const [refs] = await createMessageResponseDataService().analyzeContents([text], MESSAGE_MARKDOWN_PARSER_FLAGS);
	for (const link of refs?.links ?? []) {
		// Links in <angle brackets> count too ("escaped"): they only have no preview.
		const url = resolveLinkUrl(link.raw_url, link.text_plain ?? '');
		if (url === null || !HTTPS.test(url)) throw homeLinkNotHttpsError(link.raw_url);
		contentModerationService.scanUrl(url, context(guildId, userId));
	}
}

/** Checks the label and the address, and returns the link as it is stored. */
export function checkSoverixHomeLink(guildId: GuildID, userId: UserID, link: SoverixHomeLink): SoverixHomeLink {
	contentModerationService.scanText(link.label, context(guildId, userId));
	return link.url === null ? link : {...link, url: checkUrl(guildId, userId, link.url).href};
}

/** Checks the address against the site too, and returns the profile as it is stored. */
export function checkSoverixHomeProfile(
	guildId: GuildID,
	userId: UserID,
	{site, url: text}: SoverixHomeProfile,
): SoverixHomeProfile {
	const url = checkUrl(guildId, userId, text);
	if (!isSoverixHomeSiteUrl(site, url)) throw homeProfileOtherSiteError(text);
	return {site, url: url.href};
}

export function assertSoverixHomeEmailAllowed(guildId: GuildID, userId: UserID, email: string): void {
	const scan = context(guildId, userId);
	contentModerationService.scanText(email, scan);
	contentModerationService.scanUrl(`https://${email.split('@').at(-1)}/`, scan);
}

/** What a member of the team is called. A title must not pass somebody off as the staff of the instance or as Sovi. */
export async function assertSoverixHomeTitleAllowed(guildId: GuildID, userId: UserID, title: string): Promise<void> {
	contentModerationService.scanText(title, context(guildId, userId));
	if (await isSoverixTeamTitleRefused(guildId, title)) throw homeTitleReservedError(title);
}

/** Whether the instance forbids it by now. */
export const isSoverixHomeTextBlocked = (text: string): boolean =>
	phraseBlocklistCache.containsBannedPhrase(text) || urlBlocklistCache.containsBannedLink(text);

const isUrlBlocked = (url: string): boolean =>
	isSoverixHomeTextBlocked(url) || urlBlocklistCache.isUrlOrDomainBanned(url);

export const isSoverixHomeLinkBlocked = ({label, url}: SoverixHomeLink): boolean =>
	isSoverixHomeTextBlocked(label) || (url !== null && isUrlBlocked(url));

export const isSoverixHomeProfileBlocked = ({url}: SoverixHomeProfile): boolean => isUrlBlocked(url);

/** An address at a blocked site is blocked too. */
export const isSoverixHomeEmailBlocked = (email: string): boolean =>
	isSoverixHomeTextBlocked(email) || urlBlocklistCache.isUrlOrDomainBanned(`https://${email.split('@').at(-1)}/`);
