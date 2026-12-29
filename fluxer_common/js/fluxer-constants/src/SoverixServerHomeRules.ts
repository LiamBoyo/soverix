// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SOVERIX_HOME_EMAIL_MAX_LENGTH,
	SOVERIX_HOME_SITE_DOMAINS,
	type SoverixHomeBlockType,
	type SoverixHomeSite,
} from '@fluxer/constants/src/SoverixServerHomeConstants';

/* What the web client decides about the home page of a community, some of it together with the API. Pure. */

/** See SoverixHomeResponse. */
interface HomeState {
	enabled: boolean;
	open_on_join: boolean;
	blocks: ReadonlyArray<unknown>;
}

/** Without a block to see there is no page, and no row in the channel list either. */
export const isSoverixHomeShown = (home: HomeState | null | undefined): boolean =>
	Boolean(home?.enabled && home.blocks.length > 0);

/** Whether somebody who has just joined starts on the home page. Otherwise the channel of the invite opens. */
export const opensSoverixHomeOnJoin = (home: HomeState | null | undefined): boolean =>
	isSoverixHomeShown(home) && home?.open_on_join === true;

export const SOVERIX_HOME_FRESH_JOIN_MS = 5 * 60_000;

/**
 * Signing in on the page of an invite joins on the server, so the client finds a member already. Such a member is new
 * when they joined after the client was opened, and only moments ago.
 */
export const isSoverixHomeFreshJoin = (joinedAt: number, clientOpenedAt: number, now: number): boolean =>
	joinedAt >= clientOpenedAt && now - joinedAt < SOVERIX_HOME_FRESH_JOIN_MS;

/** Where the link leads, shown next to its label. Names in other scripts stay in punycode, so they cannot mislead. */
export function soverixHomeLinkHost(url: string): string {
	if (!URL.canParse(url)) return '';
	return new URL(url).host.replace(/^www\./u, '');
}

/** The same with the path, for a profile. */
export function soverixHomeProfileTarget(url: string): string {
	if (!URL.canParse(url)) return '';
	return soverixHomeLinkHost(url) + new URL(url).pathname.replace(/\/+$/u, '');
}

/** Null when it is no plain https address. A name before the host is made to mislead: https://bank.com@evil.example */
export function parseSoverixHomeUrl(text: string): URL | null {
	const url = /^https:\/\//iu.test(text) && URL.canParse(text) ? new URL(text) : null;
	return url && !url.username && !url.password ? url : null;
}

/** Whether the address belongs to the site: its own domain, also with www. or as the page for phones. */
export function isSoverixHomeSiteUrl(site: SoverixHomeSite, url: URL): boolean {
	const domains = SOVERIX_HOME_SITE_DOMAINS[site];
	return domains === null || domains.includes(url.host.replace(/^(?:www|m|mobile)\./u, ''));
}

export type SoverixHomeProfileProblem = 'url' | 'site';

/** What keeps the profile from being saved. */
export function findSoverixHomeProfileProblem(site: SoverixHomeSite, text: string): SoverixHomeProfileProblem | null {
	const url = parseSoverixHomeUrl(text.trim());
	if (!url) return 'url';
	return isSoverixHomeSiteUrl(site, url) ? null : 'site';
}

/** A plain address, without a name around it. */
const EMAIL = /^[a-z\d.!#$%&'*+/=?^_`{|}~-]+@[a-z\d](?:[a-z\d-]*[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?)+$/iu;
export const isSoverixHomeEmail = (text: string): boolean =>
	text.length <= SOVERIX_HOME_EMAIL_MAX_LENGTH && EMAIL.test(text);

export type SoverixHomeLinkProblem = 'label' | 'url' | 'channel';

export interface SoverixHomeLinkDraft {
	kind: 'url' | 'channel';
	label: string;
	url: string;
	channelId: string | null;
}

/** What keeps the link from being saved. The API checks all of it again, and more. */
export function findSoverixHomeLinkProblem(link: SoverixHomeLinkDraft): SoverixHomeLinkProblem | null {
	if (!link.label.trim()) return 'label';
	if (link.kind === 'channel') return link.channelId === null ? 'channel' : null;
	return parseSoverixHomeUrl(link.url.trim()) ? null : 'url';
}

/** The blocks with one of them a place up (-1) or down (1). */
export function moveSoverixHomeBlock<T extends {type: SoverixHomeBlockType}>(
	blocks: ReadonlyArray<T>,
	type: SoverixHomeBlockType,
	step: -1 | 1,
): Array<T> {
	const from = blocks.findIndex((block) => block.type === type);
	const to = from + step;
	const next = [...blocks];
	if (from < 0 || to < 0 || to >= blocks.length) return next;
	[next[from], next[to]] = [next[to]!, next[from]!];
	return next;
}
