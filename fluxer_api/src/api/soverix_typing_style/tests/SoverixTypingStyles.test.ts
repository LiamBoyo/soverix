// SPDX-License-Identifier: AGPL-3.0-or-later

import type {TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createUserID} from '@app/api/BrandedTypes';
import {setupTestGuildWithMembers} from '@app/api/channel/tests/ChannelTestUtils';
import {createEmoji, createTestGuild, getGifDataUrl, getPngDataUrl} from '@app/api/emoji/tests/EmojiTestUtils';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import {soverixTypingStyleRepository as styles} from '@app/api/soverix_typing_style/SoverixTypingStyleRepository';
import {
	clearSoverixTypingStyleCache,
	deleteSoverixTypingStyle,
	parseSoverixTypingStyle,
} from '@app/api/soverix_typing_style/SoverixTypingStyleService';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import type {SoverixOwnTypingStyleResponse} from '@fluxer/schema/src/domains/user/SoverixTypingStyleSchemas';
import {afterEach, beforeEach, describe, expect, type MockInstance, test, vi} from 'vitest';

const STYLE = {emojis: [{name: '🐶'}], animation: 'wave', verb: 'barking'} as const;

describe('Soverix typing style parsing', () => {
	test('reads a stored style', () => {
		expect(parseSoverixTypingStyle(JSON.stringify(STYLE))).toEqual(STYLE);
	});
	test.each([
		'{nope',
		JSON.stringify({...STYLE, verb: 'is typing'}),
		JSON.stringify({...STYLE, animation: 'spin'}),
		JSON.stringify({...STYLE, emojis: [{name: 'abc'}]}),
		JSON.stringify({...STYLE, emojis: [{name: '🐶'}, {name: '🐶'}, {name: '🐶'}, {name: '🐶'}]}),
	])('reads a broken style as the default: %s', (text) => {
		expect(parseSoverixTypingStyle(text)).toBeNull();
	});
});

describe('Soverix typing styles', () => {
	let harness: ApiTestHarness;
	let owner: TestAccount;
	let member: TestAccount;
	let guildId: string;
	let channelId: string;
	let dispatchGuild: MockInstance<IGatewayService['dispatchGuild']>;

	const update = (body: Record<string, unknown>, token = member.token) =>
		createBuilder<SoverixOwnTypingStyleResponse>(harness, token)
			.patch('/users/@me/soverix-typing-style')
			.body(body)
			.executeRaw();
	const own = (token = member.token) =>
		createBuilder<SoverixOwnTypingStyleResponse>(harness, token).get('/users/@me/soverix-typing-style').execute();
	const typingPayload = async (token = member.token) => {
		dispatchGuild.mockClear();
		await createBuilder(harness, token).post(`/channels/${channelId}/typing`).body({}).expect(204).execute();
		const call = dispatchGuild.mock.calls.find(([params]) => params.event === 'TYPING_START');
		return call?.[0].data as Record<string, unknown>;
	};

	beforeEach(async () => {
		harness = await createApiTestHarness();
		clearSoverixTypingStyleCache();
		const setup = await setupTestGuildWithMembers(harness, 1);
		owner = setup.owner;
		member = setup.members[0]!;
		guildId = setup.guild.id;
		channelId = setup.systemChannel.id;
		await styles.setEnabled(true);
		dispatchGuild = vi.spyOn(getGatewayService(), 'dispatchGuild');
	});
	afterEach(async () => {
		dispatchGuild?.mockRestore();
		clearSoverixTypingStyleCache();
		await harness?.shutdown();
	});

	test('is off by default: the endpoints refuse and TYPING_START carries null', async () => {
		await styles.setEnabled(false);
		clearSoverixTypingStyleCache();
		expect((await update({style: STYLE})).response.status).toBe(403);
		const config = await createBuilder<{enabled: boolean}>(harness, member.token)
			.get('/soverix/typing-style/config')
			.execute();
		expect(config.enabled).toBe(false);
		const payload = await typingPayload();
		expect(payload.soverix_typing_style).toBeNull();
		expect(payload.user_id).toBe(member.userId);
	});

	test('a saved style goes out on TYPING_START', async () => {
		expect(await typingPayload()).toMatchObject({soverix_typing_style: null});
		const {response, json} = await update({style: STYLE});
		expect(response.status).toBe(200);
		expect(json).toEqual({style: STYLE, show_others: true});
		expect(await own()).toEqual({style: STYLE, show_others: true});
		expect((await typingPayload()).soverix_typing_style).toEqual(STYLE);
	});

	test('the default style and show_others on leave no row', async () => {
		await update({style: STYLE, show_others: false});
		expect(await styles.getRow(createUserID(BigInt(member.userId)))).not.toBeNull();
		await update({style: {emojis: [], animation: 'pulse', verb: 'typing'}});
		expect(await own()).toEqual({style: null, show_others: false});
		await update({show_others: true});
		expect(await styles.getRow(createUserID(BigInt(member.userId)))).toBeNull();
	});

	test('without emojis the animation is dropped', async () => {
		const {json} = await update({style: {emojis: [], animation: 'ring', verb: 'meowing'}});
		expect(json.style).toEqual({emojis: [], animation: 'none', verb: 'meowing'});
	});

	test('show_others is kept when only the style changes, and the other way round', async () => {
		await update({show_others: false});
		await update({style: STYLE});
		expect(await own()).toEqual({style: STYLE, show_others: false});
		await update({show_others: true});
		expect(await own()).toEqual({style: STYLE, show_others: true});
		await update({style: null});
		expect(await own()).toEqual({style: null, show_others: true});
	});

	test('rejects free text, unknown values and too many emojis', async () => {
		const bad = [
			{style: {...STYLE, verb: 'is coding...'}},
			{style: {...STYLE, animation: 'spin'}},
			{style: {...STYLE, emojis: [{name: 'hello'}]}},
			{style: {...STYLE, emojis: [{name: '🐶'}, {name: '🐱'}, {name: '🐭'}, {name: '🐹'}]}},
			{style: {...STYLE, emojis: [{id: '1', name: '🐶'}]}},
		];
		for (const body of bad) expect((await update(body)).response.status).toBe(400);
	});

	test('custom emojis must come from a guild of the user; the server decides if they are animated', async () => {
		const still = await createEmoji(harness, owner.token, guildId, {name: 'still', image: getPngDataUrl()});
		const moving = await createEmoji(harness, owner.token, guildId, {name: 'moving', image: getGifDataUrl()});
		const {json} = await update({
			style: {emojis: [{id: still.id}, {id: moving.id}, {name: '✨'}], animation: 'pulse', verb: 'plotting'},
		});
		expect(json.style?.emojis).toEqual([
			{id: still.id, animated: false},
			{id: moving.id, animated: true},
			{name: '✨'},
		]);

		const otherGuild = await createTestGuild(harness, owner.token, 'Elsewhere');
		const foreign = await createEmoji(harness, owner.token, otherGuild.id, {name: 'foreign', image: getPngDataUrl()});
		const refused = await update({
			style: {emojis: [{name: '🐶'}, {id: foreign.id}], animation: 'none', verb: 'typing'},
		});
		expect(refused.response.status).toBe(400);
		expect(refused.json).toMatchObject({code: 'SOVERIX_TYPING_STYLE_EMOJI_UNAVAILABLE', index: 1});

		const unknown = await update({style: {emojis: [{id: '123456789'}], animation: 'none', verb: 'typing'}});
		expect(unknown.response.status).toBe(400);
	});

	test('account deletion removes the row', async () => {
		await update({style: STYLE});
		const userId = createUserID(BigInt(member.userId));
		await deleteSoverixTypingStyle(userId);
		expect(await styles.getRow(userId)).toBeNull();
		expect((await typingPayload()).soverix_typing_style).toBeNull();
	});
});
