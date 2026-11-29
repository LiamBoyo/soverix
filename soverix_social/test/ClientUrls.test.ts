// SPDX-License-Identifier: AGPL-3.0-or-later

// The web client's URL rules (fluxer_app has no unit test runner, so they are covered here).
import {describe, expect, test} from 'vitest';
import {
	pickSocialOrigin,
	resolveSocialPath,
	socialApiBase,
} from '../../fluxer_app/src/features/soverix_social/api/SocialUrls.ts';

const WEB = 'https://web.soverix.chat/channels/@social';
const DESKTOP = 'fluxer-app://app/channels/@social';

describe('pickSocialOrigin', () => {
	test('web client: same origin means relative URLs', () => {
		expect(pickSocialOrigin(['https://web.soverix.chat', 'https://web.soverix.chat/api'], WEB)).toBe('');
	});
	test('desktop: the instance https origin', () => {
		expect(pickSocialOrigin(['https://web.soverix.chat', undefined], DESKTOP)).toBe('https://web.soverix.chat');
	});
	test('a plain http origin is never picked for another origin', () => {
		expect(pickSocialOrigin(['http://web.soverix.chat', 'http://api.example'], DESKTOP)).toBe('');
		expect(pickSocialOrigin(['http://web.soverix.chat', 'https://api.soverix.chat/v1'], DESKTOP)).toBe(
			'https://api.soverix.chat',
		);
		expect(pickSocialOrigin(['http://evil.example'], WEB)).toBe('');
	});
	test('other schemes and junk are skipped', () => {
		expect(pickSocialOrigin(['ws://x.example', 'javascript:alert(1)', 'fluxer-app://app', '::'], DESKTOP)).toBe('');
		expect(pickSocialOrigin([null, ''], DESKTOP)).toBe('');
	});
	test('local development over http stays same-origin', () => {
		expect(pickSocialOrigin(['http://localhost:8088'], 'http://localhost:8088/channels/@social')).toBe('');
	});
});

describe('socialApiBase', () => {
	test('uses the picked origin, else the page origin only for http(s) pages', () => {
		expect(socialApiBase('https://web.soverix.chat', {protocol: 'fluxer-app:', origin: 'null'})).toBe(
			'https://web.soverix.chat',
		);
		expect(socialApiBase('', {protocol: 'https:', origin: 'https://web.soverix.chat'})).toBe(
			'https://web.soverix.chat',
		);
		expect(socialApiBase('', {protocol: 'fluxer-app:', origin: 'null'})).toBeNull();
		expect(socialApiBase('', {protocol: 'file:', origin: 'null'})).toBeNull();
	});
});

describe('resolveSocialPath', () => {
	test('service paths get the origin, https URLs pass, everything else is dropped', () => {
		expect(resolveSocialPath('/social/v1/media/1?exp=2&sig=x', '')).toBe('/social/v1/media/1?exp=2&sig=x');
		expect(resolveSocialPath('/social/v1/media/1', 'https://web.soverix.chat')).toBe(
			'https://web.soverix.chat/social/v1/media/1',
		);
		expect(resolveSocialPath('https://cdn.example/x.webp', '')).toBe('https://cdn.example/x.webp');
		for (const bad of ['http://web.soverix.chat/x', '//evil.example/x', '/\\evil.example', 'javascript:alert(1)', '']) {
			expect(resolveSocialPath(bad, 'https://web.soverix.chat')).toBe('');
		}
	});
});
