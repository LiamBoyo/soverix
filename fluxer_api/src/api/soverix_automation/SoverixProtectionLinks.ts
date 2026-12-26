// SPDX-License-Identifier: AGPL-3.0-or-later

import {domainToUnicode} from 'node:url';
import {Config} from '@app/api/Config';
import {movedWebOriginHostnames} from '@app/api/instance/LegacyWebOrigins';
import {extractUrlCandidates, normalizeHostname} from '@app/api/utils/UrlNormalizer';
import {
	SOVERIX_PROTECTION_ALWAYS_ALLOWED,
	type SoverixProtectionInvitePlatform,
} from '@fluxer/constants/src/SoverixProtectionConstants';
import {OFFICIAL_LINK_ALIASES} from '@fluxer/instance_bootstrap/src/OfficialInstance';
import {getDomain, parse as parseDomain} from 'tldts';

/*
 * Finds the links of a text for the link rules. It only reads the text: no link is ever opened, so the target of a
 * shortened link stays unknown.
 */

export interface SoverixInviteLink {
	kind: 'invites';
	platform: SoverixProtectionInvitePlatform;
	code: string;
	host: string;
	key: string;
}

export interface SoverixPageLink {
	kind: 'pages';
	host: string;
	/**
	 * Whether it counts where only listed sites are allowed. Without http(s) the client makes no link of it, and
	 * "readme.md" or "igen.de" is mostly no site at all. A list of forbidden sites finds them too.
	 */
	explicit: boolean;
	key: string;
}

export type SoverixLink = SoverixInviteLink | SoverixPageLink;

/** Where links end. Brackets too: in [a](https://x.hu/)[b](https://y.hu) there are two. The host is never cut. */
const SEPARATORS = /[\s<>()[\]{}|"'`\u201c\u201d]+/u;
const NEXT_SCHEME = /(?=https?:\/\/)|(?=(?:soverix|fluxer):\/\/)/iu;
const APP_LINK = /^(?:soverix|fluxer):\/\/(?<path>.*)$/iu;
/** The end of bold, italic or crossed out text is no part of a link. */
const TRAILING_MARKUP = /[*_~.,;:!?]+$/u;
const MARKDOWN_ESCAPE = /\\(?=[!-/:-@[-`{-~])/gu;
// eslint-disable-next-line fluxer/no-message-syntax-scan -- must also see links that the client does not render
const IPV6_LINK = /https?:\/\/(\[[\da-f:.]+\])/giu;
const HOST = /^[a-z\d._-]+$/u;
const INVITE_CODE = /^[A-Za-z0-9-]{2,32}/u;

/** `path`: what stands before the code. Empty where the whole host is for invites. */
interface InviteHost {
	platform: SoverixProtectionInvitePlatform;
	path: ReadonlyArray<string>;
}

let inviteHosts: Map<string, Array<InviteHost>> | null = null;

function getInviteHosts(): Map<string, Array<InviteHost>> {
	if (inviteHosts) return inviteHosts;
	const hosts = new Map<string, Array<InviteHost>>();
	const add = (platform: SoverixProtectionInvitePlatform, base: string) => {
		const {hostname, pathname} = new URL(base.includes('://') ? base : `https://${base}`);
		const known = hosts.get(hostname) ?? [];
		known.push({platform, path: pathname.split('/').filter(Boolean)});
		// The longest path first, or the "invite" of soverix.gg/invite/abc would be the code.
		known.sort((a, b) => b.path.length - a.path.length);
		hosts.set(hostname, known);
	};
	const {invite, webApp, webAppOrigins} = Config.endpoints;
	add('soverix', invite);
	for (const base of [webApp, ...webAppOrigins]) add('soverix', `${new URL(base).origin}/invite`);
	for (const host of [...movedWebOriginHostnames(), 'web.soverix.chat', 'soverix.chat', 'soverix.gg']) {
		add('soverix', `${host}/invite`);
	}
	add('soverix', 'soverix.gg');
	for (const base of OFFICIAL_LINK_ALIASES.invite) add('fluxer', base);
	for (const host of ['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com', 'discord.gg']) {
		add('discord', `${host}/invite`);
	}
	add('discord', 'discord.gg');
	inviteHosts = hosts;
	return hosts;
}

function decodePath(value: string): string {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}

const inviteLink = (platform: SoverixProtectionInvitePlatform, host: string, code: string): SoverixInviteLink => ({
	kind: 'invites',
	platform,
	host,
	code,
	key: `${platform}:${code}`,
});

function findInviteIn(host: string, url: URL): SoverixInviteLink | null {
	const rules = getInviteHosts().get(host) ?? getInviteHosts().get(host.replace(/^www\./u, ''));
	if (!rules) return null;
	// Older links keep the path behind /#/.
	const paths = [url.pathname, ...(url.hash.startsWith('#/') ? [url.hash.slice(1)] : [])];
	for (const path of paths) {
		const parts = decodePath(path)
			.split('/')
			.filter((part) => part !== '');
		for (const rule of rules) {
			if (!rule.path.every((part, index) => parts[index]?.toLowerCase() === part)) continue;
			const code = INVITE_CODE.exec(parts[rule.path.length] ?? '')?.[0];
			if (code) return inviteLink(rule.platform, host, code);
		}
	}
	return null;
}

function parseLink(candidate: string, typedScheme: boolean): SoverixLink | null {
	let url: URL;
	try {
		url = new URL(candidate);
	} catch {
		return null;
	}
	const host = normalizeHostname(url.hostname);
	// What is left is a mistyped end: the same link was found without it too.
	if (!host || !HOST.test(host)) return null;
	const invite = findInviteIn(host, url);
	if (invite) return invite;
	const known = typedScheme || parseDomain(host, {allowPrivateDomains: false}).isIcann === true;
	if (!known) return null;
	const explicit = typedScheme || host.startsWith('www.') || url.pathname.length > 1;
	return {kind: 'pages', host, explicit, key: `${explicit ? '' : '~'}${url.href}`};
}

function linksOf(text: string): Array<SoverixLink> {
	const links: Array<SoverixLink> = [];
	for (const piece of text.split(SEPARATORS)) {
		// A link inside of another one is a way around the filter, or a redirect: both count.
		for (const part of piece.split(NEXT_SCHEME)) {
			const app = APP_LINK.exec(part);
			if (app) {
				// A link into the app. It opens no site, but it can be an invite.
				const [first, code] = app.groups!['path']!.split(/[/?#]+/u).filter((step) => step !== '' && step !== '-');
				const found = first?.toLowerCase() === 'invite' ? INVITE_CODE.exec(decodePath(code ?? ''))?.[0] : undefined;
				if (found) links.push(inviteLink('soverix', 'soverix:', found));
				continue;
			}
			const typed = part.replace(TRAILING_MARKUP, '');
			for (const candidate of extractUrlCandidates(typed)) {
				// The candidates have a scheme even when the text has none.
				const link = parseLink(candidate, typed.startsWith(candidate));
				if (link) links.push(link);
			}
		}
	}
	return links;
}

/** Every different link of the texts, in their order. */
export function findSoverixLinks(texts: ReadonlyArray<string | null | undefined>): Array<SoverixLink> {
	const found = new Map<string, SoverixLink>();
	const add = (link: SoverixLink) => {
		if (!found.has(link.key)) found.set(link.key, link);
	};
	for (const text of texts) {
		if (!text || !/[.:\u3002\uff0e\uff61]/u.test(text)) continue;
		for (const [, host] of text.matchAll(IPV6_LINK)) add({kind: 'pages', host: host!, explicit: true, key: host!});
		linksOf(text).forEach(add);
		// [text](https://example\.com) opens example.com.
		if (text.includes('\\')) linksOf(text.replace(MARKDOWN_ESCAPE, '')).forEach(add);
	}
	return [...found.values()];
}

/** Letters of other alphabets that look like a Latin one. By look, not by sound: Cyrillic er is a p here. */
const LOOKALIKES = new Map(
	Object.entries({
		a: '\u0430\u03b1\u0251',
		b: '\u044c\u0184\u0253',
		c: '\u0441\u03f2\u1d04',
		d: '\u0501\u0257\u0111',
		e: '\u0435\u03b5\u0454\u04bd',
		g: '\u0261\u0581\u0260',
		h: '\u04bb\u0570\u043d\u0127',
		i: '\u0456\u03b9\u0131\u0269\u04cf',
		j: '\u0458\u03f3\u0237',
		k: '\u043a\u03ba\u0138\u0199',
		l: '\u0142\u029f\u01c0',
		m: '\u043c\u1d0d',
		n: '\u043f\u03b7\u0578\u057c',
		o: '\u043e\u03bf\u0585\u00f8\u03c3',
		p: '\u0440\u03c1\u01bf',
		q: '\u051b\u0566',
		r: '\u0433\u1d26',
		s: '\u0455\ua731\u01bd',
		t: '\u0442\u03c4\u0167',
		u: '\u057d\u03c5\u028b',
		v: '\u0475\u03bd',
		w: '\u051d\u03c9\u0461\u1d21',
		x: '\u0445\u03c7',
		y: '\u0443\u03b3\u04af\u028f',
		z: '\u1d22\u01b6',
	}).flatMap(([latin, others]) => Array.from(others, (letter) => [letter, latin] as const)),
);
/** The accented letters of Hungarian: p\u00e9lda.hu and pelda.hu are two ordinary, different sites. */
const HUNGARIAN = /[\u00e1\u00e9\u00ed\u00f3\u00f6\u0151\u00fa\u00fc\u0171]/u;

/** The host as people read it. Only for finding a forbidden site, never for allowing one. */
export function soverixHostLookalike(host: string): string {
	if (!host.includes('xn--')) return host;
	return Array.from(domainToUnicode(host).normalize('NFC'), (letter) => {
		if (HUNGARIAN.test(letter)) return letter;
		const base = letter.normalize('NFKD').replace(/\p{M}+/gu, '');
		return LOOKALIKES.get(base) ?? base;
	}).join('');
}

/** The host itself or a subdomain. example.com is not a part of badexample.com. */
export function isSoverixHostIn(host: string, domains: ReadonlySet<string>): boolean {
	for (let rest = host; ; ) {
		if (domains.has(rest)) return true;
		const dot = rest.indexOf('.');
		if (dot === -1) return false;
		rest = rest.slice(dot + 1);
	}
}

let alwaysAllowed: ReadonlySet<string> | null = null;

/** Soverix itself, wherever this instance runs, and the GIF search. */
export function isSoverixAlwaysAllowed(host: string): boolean {
	if (!alwaysAllowed) {
		const {webApp, webAppOrigins, media, staticCdn, invite, gift} = Config.endpoints;
		const own = [webApp, ...webAppOrigins, media, staticCdn, invite, gift].flatMap((url) => {
			const known = url && URL.canParse(url) ? normalizeHostname(new URL(url).hostname) : null;
			return known ? [known] : [];
		});
		alwaysAllowed = new Set([...SOVERIX_PROTECTION_ALWAYS_ALLOWED, ...own]);
	}
	return isSoverixHostIn(host, alwaysAllowed);
}

/**
 * What an admin typed as a site: a domain, *.domain or a whole link. Null when it is none, or so broad that it would
 * stand for a whole country (co.uk).
 */
export function parseSoverixDomain(text: string): string | null {
	const bare = text
		.trim()
		.replace(/^https?:\/\//iu, '')
		.replace(/^\*\./u, '');
	if (bare === '' || /\s/u.test(bare)) return null;
	let host: string | null;
	try {
		host = normalizeHostname(new URL(`http://${bare}`).hostname);
	} catch {
		return null;
	}
	if (!host) return null;
	const domain = parseDomain(host, {allowPrivateDomains: false});
	if (domain.isIp) return host;
	if (!getDomain(host, {allowPrivateDomains: false}) || domain.isIcann !== true) return null;
	return host.replace(/^www\.(?=.*\.)/u, '');
}

/** The one invite in what an admin typed for a partner. */
export function parseSoverixInvite(text: string): SoverixInviteLink | null {
	const links = findSoverixLinks([text]);
	return links.length === 1 && links[0]!.kind === 'invites' ? links[0]! : null;
}
