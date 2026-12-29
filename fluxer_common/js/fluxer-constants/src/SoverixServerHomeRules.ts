// SPDX-License-Identifier: AGPL-3.0-or-later

import type {SoverixHomeBlockType} from '@fluxer/constants/src/SoverixServerHomeConstants';

/* What the web client decides about the home page of a community. Pure, so it is tested here. */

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
	const text = link.url.trim();
	const url = /^https:\/\//iu.test(text) && URL.canParse(text) ? new URL(text) : null;
	return url && !url.username && !url.password ? null : 'url';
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
