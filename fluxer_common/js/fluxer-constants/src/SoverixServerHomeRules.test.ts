// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	findSoverixHomeLinkProblem,
	findSoverixHomeProfileProblem,
	isSoverixHomeEmail,
	isSoverixHomeFreshJoin,
	isSoverixHomeShown,
	moveSoverixHomeBlock,
	opensSoverixHomeOnJoin,
	SOVERIX_HOME_FRESH_JOIN_MS,
	soverixHomeLinkHost,
	soverixHomeProfileTarget,
} from '@fluxer/constants/src/SoverixServerHomeRules';
import {describe, expect, it} from 'vitest';

const home = {enabled: true, open_on_join: true, blocks: [{type: 'hero'}]};

describe('the home page of a community', () => {
	it('is there only when it is on and has something to show', () => {
		expect(isSoverixHomeShown(home)).toBe(true);
		expect(isSoverixHomeShown({...home, blocks: []})).toBe(false);
		expect(isSoverixHomeShown({...home, enabled: false})).toBe(false);
		expect(isSoverixHomeShown(null)).toBe(false);
	});

	it('opens for a new member only when the switch is on and the page is there', () => {
		expect(opensSoverixHomeOnJoin(home)).toBe(true);
		expect(opensSoverixHomeOnJoin({...home, open_on_join: false})).toBe(false);
		expect(opensSoverixHomeOnJoin({...home, blocks: []})).toBe(false);
		expect(opensSoverixHomeOnJoin(undefined)).toBe(false);
	});
});

describe('isSoverixHomeFreshJoin', () => {
	const opened = 1_000_000;
	it('takes a join after the client was opened', () => {
		expect(isSoverixHomeFreshJoin(opened + 1, opened, opened + 2)).toBe(true);
	});
	it('leaves out older members and joins from before the client was opened', () => {
		expect(isSoverixHomeFreshJoin(opened - 1, opened, opened + 2)).toBe(false);
		expect(isSoverixHomeFreshJoin(opened, opened, opened + SOVERIX_HOME_FRESH_JOIN_MS)).toBe(false);
	});
});

describe('soverixHomeLinkHost', () => {
	it.each([
		['https://www.example.com/path?q=1', 'example.com'],
		['https://sub.example.com:8443/', 'sub.example.com:8443'],
		['https://p\u0430ypal.com/', 'xn--pypal-4ve.com'],
		['no address', ''],
	])('%s leads to %s', (url, host) => {
		expect(soverixHomeLinkHost(url)).toBe(host);
	});
});

describe('findSoverixHomeLinkProblem', () => {
	const link = {kind: 'url' as const, label: 'Rules', url: 'https://example.com', channelId: null};
	it('accepts an https address and a channel', () => {
		expect(findSoverixHomeLinkProblem(link)).toBeNull();
		expect(findSoverixHomeLinkProblem({...link, kind: 'channel', url: '', channelId: '1'})).toBeNull();
	});
	it('names the field that is wrong', () => {
		expect(findSoverixHomeLinkProblem({...link, label: '  '})).toBe('label');
		expect(findSoverixHomeLinkProblem({...link, kind: 'channel'})).toBe('channel');
	});
	it.each(['http://example.com', 'javascript:alert(1)', 'example.com', 'https://', 'https://bank.com@evil.example'])(
		'refuses %s',
		(url) => {
			expect(findSoverixHomeLinkProblem({...link, url})).toBe('url');
		},
	);
});

describe('findSoverixHomeProfileProblem', () => {
	it.each([
		['twitter', 'https://twitter.com/soverix'],
		['twitter', 'https://x.com/soverix'],
		['twitter', ' https://mobile.X.com/soverix '],
		['youtube', 'https://youtu.be/abc'],
		['youtube', 'https://m.youtube.com/@soverix'],
		['bluesky', 'https://bsky.app/profile/soverix.chat'],
		['telegram', 'https://t.me/soverix'],
		['instagram', 'https://www.instagram.com/soverix'],
		['facebook', 'https://fb.com/soverix'],
		['tiktok', 'https://www.tiktok.com/@soverix'],
		['twitch', 'https://twitch.tv/soverix'],
		['github', 'https://github.com/soverix'],
		['discord', 'https://discord.gg/abc'],
		['furaffinity', 'https://www.furaffinity.net/user/soverix/'],
		['mastodon', 'https://social.example/@soverix'],
		['website', 'https://soverix.chat'],
	] as const)('accepts for %s: %s', (site, url) => {
		expect(findSoverixHomeProfileProblem(site, url)).toBeNull();
	});
	it.each([
		['twitter', 'https://twitter.com.evil.example/soverix'],
		['twitter', 'https://eviltwitter.com/soverix'],
		['twitter', 'https://evil.example/twitter.com'],
		['twitter', 'https://evil.example/?x=https://x.com'],
		['twitter', 'https://x.com:8443/soverix'],
		['github', 'https://somebody.github.com/'],
		['github', 'https://gitlab.com/soverix'],
		['telegram', 'https://t\u0435legram.me/soverix'],
	] as const)('refuses for %s: %s', (site, url) => {
		expect(findSoverixHomeProfileProblem(site, url)).toBe('site');
	});
	it.each(['http://x.com/a', 'x.com/a', '', 'https://x.com@evil.example/', 'javascript:alert(1)'])(
		'takes %s for no address',
		(url) => {
			expect(findSoverixHomeProfileProblem('twitter', url)).toBe('url');
			expect(findSoverixHomeProfileProblem('website', url)).toBe('url');
		},
	);
	it('shows the path next to the host', () => {
		expect(soverixHomeProfileTarget('https://www.twitch.tv/soverix/?a=1#b')).toBe('twitch.tv/soverix');
		expect(soverixHomeProfileTarget('https://soverix.chat/')).toBe('soverix.chat');
	});
});

describe('isSoverixHomeEmail', () => {
	it.each(['hello@example.com', 'first.last+tag@mail.example.co.uk'])('accepts %s', (text) => {
		expect(isSoverixHomeEmail(text)).toBe(true);
	});
	it.each([
		'hello',
		'hello@localhost',
		'Hello <hello@example.com>',
		'a@b@example.com',
		'hello@example.com?subject=x',
		'hello@-example.com',
		'two words@example.com',
		`${'a'.repeat(250)}@example.com`,
	])('refuses %s', (text) => {
		expect(isSoverixHomeEmail(text)).toBe(false);
	});
});

describe('moveSoverixHomeBlock', () => {
	const blocks = [{type: 'hero' as const}, {type: 'notice' as const}, {type: 'links' as const}];
	const order = (list: ReadonlyArray<{type: string}>) => list.map(({type}) => type).join();
	it('swaps neighbours', () => {
		expect(order(moveSoverixHomeBlock(blocks, 'notice', -1))).toBe('notice,hero,links');
		expect(order(moveSoverixHomeBlock(blocks, 'notice', 1))).toBe('hero,links,notice');
	});
	it('changes nothing at the ends or for a block that is not there', () => {
		expect(order(moveSoverixHomeBlock(blocks, 'hero', -1))).toBe('hero,notice,links');
		expect(order(moveSoverixHomeBlock(blocks, 'links', 1))).toBe('hero,notice,links');
		expect(order(moveSoverixHomeBlock(blocks, 'ranking', 1))).toBe('hero,notice,links');
	});
});
