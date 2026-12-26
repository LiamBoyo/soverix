// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID} from '@app/api/BrandedTypes';
import {SoverixLinkRules} from '@app/api/soverix_automation/SoverixProtectionLinkRules';
import {
	findSoverixLinks,
	parseSoverixDomain,
	parseSoverixInvite,
} from '@app/api/soverix_automation/SoverixProtectionLinks';
import {soverixRepeatText} from '@app/api/soverix_automation/SoverixProtectionSpam';
import {describe, expect, test} from 'vitest';

const GUILD = createGuildID(1n);
const entries = (domains: Array<string>) =>
	domains.map((text, index) => ({id: String(index), domain: parseSoverixDomain(text)!}));

async function stopped(
	text: string,
	{blocked = [], allowed, invites = false}: {blocked?: Array<string>; allowed?: Array<string>; invites?: boolean},
): Promise<Array<string>> {
	const rules = new SoverixLinkRules({
		invites: {enabled: invites, action: 'block'},
		pages: {enabled: true, action: 'block', mode: allowed ? 'allowlist' : 'blocklist'},
		blocked: entries(blocked),
		allowed: entries(allowed ?? []),
		partners: [{id: 'a', platform: 'discord', value: 'Partner1'}],
	});
	return (await rules.judge(findSoverixLinks([text]), GUILD)).filter((link) => link.stopped).map((link) => link.text);
}

describe('Soverix protection: forbidden sites', () => {
	const blocked = ['pelda.hu'];

	test.each([
		'https://pelda.hu',
		'https://pelda.hu/a?b=c#d',
		'HTTPS://PELDA.HU.',
		'nézd: pelda.hu',
		'https://www.pelda.hu',
		'https://a.b.pelda.hu/x',
		'**https://pelda.hu**',
		'(https://pelda.hu)',
		'<https://pelda.hu>',
		'||https://pelda.hu||',
		'[kattints](https://pelda.hu/x)',
		String.raw`[kattints](https://pelda\.hu)`,
		'https://ok.hu/)[b](https://pelda.hu)',
		'https://ok.hu/https://pelda.hu',
		'https://jo.hu@pelda.hu/',
		'https://pelda.hu:8443/',
		'https://ｐｅｌｄａ．ｈｕ/',
		'https://pelda。hu/',
	])('%s', async (text) => {
		expect(await stopped(text, {blocked})).not.toEqual([]);
	});

	test.each([
		'https://rosszpelda.hu',
		'rosszpelda.hu',
		'https://pelda.hu.masik.com',
		'https://pelda.hu-masik.com',
		'https://pelda.com',
		'https://masik.hu/pelda.hu',
		'valaki@pelda.hu',
		// Two ordinary Hungarian sites.
		'https://példa.hu',
	])('not %s', async (text) => {
		expect(await stopped(text, {blocked})).toEqual([]);
	});

	test('finds letters of other alphabets, in every spelling', async () => {
		// The first e and the a are Cyrillic.
		expect(await stopped('https://p\u0435ld\u0430.hu', {blocked})).toHaveLength(1);
		expect(await stopped(`https://a.${new URL('https://p\u0435ld\u0430.hu').hostname}`, {blocked})).toHaveLength(1);
		expect(await stopped('https://p\u1eb9lda.hu', {blocked})).toHaveLength(1);
	});

	test('an accented site can be typed either way', async () => {
		for (const typed of ['példa.hu', 'xn--plda-bpa.hu', 'https://www.Példa.hu/valami', '*.példa.hu']) {
			expect(parseSoverixDomain(typed)).toBe('xn--plda-bpa.hu');
		}
		expect(await stopped('https://PÉLDA.hu', {blocked: ['példa.hu']})).toHaveLength(1);
		expect(await stopped('https://pelda.hu', {blocked: ['példa.hu']})).toEqual([]);
	});

	test('refuses what is no site, or a whole country', () => {
		for (const typed of ['', 'hu', 'co.uk', 'com', 'két szó.hu', 'localhost', 'https://', 'pelda']) {
			expect(parseSoverixDomain(typed)).toBeNull();
		}
		expect(parseSoverixDomain('https://1.2.3.4/x')).toBe('1.2.3.4');
	});
});

describe('Soverix protection: only allowed sites', () => {
	const allowed = ['pelda.hu'];

	test.each([
		'https://pelda.hu/x',
		'**https://pelda.hu**,',
		'https://sub.pelda.hu',
		'https://klipy.com/gifs/cat',
		'https://static.klipy.com/a.webp',
		'https://soverix.chat',
		'https://web.soverix.chat/channels/1/2',
		'https://soverix.gg',
		'https://soverix.gift/abcd',
		'soverix://channels/1/2',
		// No links: the client does not make them clickable.
		'readme.md, main.rs, igen.de nem',
		'1.5 és 2.0',
		'ez nem link: és/vagy',
	])('%s', async (text) => {
		expect(await stopped(text, {allowed})).toEqual([]);
	});

	test.each([
		'https://masik.hu',
		'https://rosszpelda.hu',
		'https://soverix.chat.masik.hu',
		'https://rosszsoverix.chat',
		'https://klipy.com.masik.hu',
		'https://1.2.3.4/',
		'https://[2001:db8::1]/',
		'www.masik.hu',
		'masik.hu/valami',
		'soverix://x)https://masik.hu',
		'https://p\u0435lda.hu',
		'https://discord.gg/abcdef',
	])('not %s', async (text) => {
		expect(await stopped(text, {allowed})).not.toEqual([]);
	});
});

describe('Soverix protection: invites', () => {
	test.each([
		['https://discord.gg/abc123', 'discord:abc123'],
		['discord.gg/abc123!', 'discord:abc123'],
		['https://www.discord.com/invite/abc123?x=1', 'discord:abc123'],
		['https://discordapp.com//invite/abc123', 'discord:abc123'],
		['https://discord.gg/%61bc123', 'discord:abc123'],
		['https://discord.gg/invite/abc123', 'discord:abc123'],
		['https://fluxer.app/invite/abc123', 'fluxer:abc123'],
		['soverix.gg/abc123', 'soverix:abc123'],
		['https://soverix.gg/invite/abc123', 'soverix:abc123'],
		['https://web.soverix.chat/invite/abc123', 'soverix:abc123'],
		['https://web.soverix.chat/#/invite/abc123', 'soverix:abc123'],
		['soverix://invite/abc123', 'soverix:abc123'],
	])('%s', (text, key) => {
		expect(findSoverixLinks([text]).map((link) => link.key)).toEqual([key]);
	});

	test.each(['https://discord.com/channels/1/2', 'https://soverix.gg', 'https://web.soverix.chat/channels/1/2'])(
		'%s is none',
		(text) => {
			expect(findSoverixLinks([text]).every(({kind}) => kind === 'pages')).toBe(true);
		},
	);

	test('a partner invite passes, also where only listed sites may', async () => {
		expect(await stopped('discord.gg/Partner1', {allowed: [], invites: true})).toEqual([]);
		expect(await stopped('discord.gg/partner2', {allowed: [], invites: true})).toEqual(['discord.gg/partner2']);
		expect(parseSoverixInvite('https://discord.gg/abc https://discord.gg/def')).toBeNull();
		expect(parseSoverixInvite('https://pelda.hu')).toBeNull();
	});
});

describe('Soverix protection: what is a repetition', () => {
	test('case and spaces do not make another text', () => {
		expect(soverixRepeatText('  Gyere  IDE most! ', 10)).toBe(soverixRepeatText('gyere ide\u200b most!', 10));
	});

	test.each([
		'',
		'   ',
		'rövid',
		'123456789',
		'\u{1f600}\u{1f600}\u{1f600}\u{1f600}\u{1f600}\u{1f600}\u{1f600}\u{1f600}\u{1f600}\u{1f600}\u{1f600}\u{1f600}',
		'\u{1f468}\u200d\u{1f469}\u200d\u{1f467} \u{1f1ed}\u{1f1fa} 1\ufe0f\u20e3 \u2764\ufe0f \u{1f44d}\u{1f3fd}',
		'<:alma:123456789012345678> <a:korte:123456789012345678>',
		'szia <:alma:123456789012345678>',
		'<@123456789012345678>',
	])('not %j', (text) => {
		expect(soverixRepeatText(text, 10)).toBeNull();
	});

	test('the length can be changed', () => {
		expect(soverixRepeatText('rövid', 5)).toBe('rövid');
		expect(soverixRepeatText('1234567890', 10)).toBe('1234567890');
	});
});
