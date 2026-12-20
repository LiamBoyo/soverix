// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createUserID, type UserID} from '@app/api/BrandedTypes';
import {createDmChannel, setupTestGuildWithMembers} from '@app/api/channel/tests/ChannelTestUtils';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import {acceptInvite, createChannelInvite, sendMessage} from '@app/api/message/tests/MessageTestUtils';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import {settleSoverixLevelHooks} from '@app/api/soverix_levels/SoverixLevelHooks';
import {MemorySoverixLevelHotStore, setSoverixLevelHotStore} from '@app/api/soverix_levels/SoverixLevelHotStore';
import {soverixLevelRepository as repo} from '@app/api/soverix_levels/SoverixLevelRepository';
import {
	adjustSoverixXp,
	clearSoverixLevelConfigCache,
	deleteSoverixLevelData,
	getSoverixLevelAdminUser,
	getSoverixLevelAnomalies,
	rebuildSoverixLeaderboard,
	setSoverixLevelExclusion,
	setSoverixLevelMode,
	setSoverixLevelTuning,
} from '@app/api/soverix_levels/SoverixLevelService';
import {collectSoverixUserData} from '@app/api/soverix_levels/SoverixUserDataExport';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {
	SOVERIX_LEVEL_DEFAULT_TUNING,
	SOVERIX_LEVEL_UP_EVENT,
	SoverixLevelErrorCodes,
} from '@fluxer/constants/src/SoverixLevelConstants';
import type {
	SoverixLeaderboardResponse,
	SoverixOwnLevelResponse,
	SoverixRankCardResponse,
} from '@fluxer/schema/src/domains/user/SoverixLevelSchemas';
import {afterEach, beforeEach, describe, expect, type MockInstance, test, vi} from 'vitest';

/* Test accounts are minutes old, so the tests allow new accounts and guilds; the age rules have unit tests. */
const TUNING = {...SOVERIX_LEVEL_DEFAULT_TUNING, min_account_age_days: 0, min_guild_age_days: 0};

describe('Soverix LevelUP', () => {
	let harness: ApiTestHarness;
	let store: MemorySoverixLevelHotStore;
	let owner: TestAccount;
	let alice: TestAccount;
	let bob: TestAccount;
	let channelId: string;
	let guildId: string;
	let dispatchPresence: MockInstance<IGatewayService['dispatchPresence']>;

	const uid = (account: TestAccount): UserID => createUserID(BigInt(account.userId));
	const say = async (account: TestAccount, content: string, channel = channelId) => {
		await sendMessage(harness, account.token, channel, content);
		await settleSoverixLevelHooks();
	};
	const total = async (account: TestAccount) => (await repo.getLevel(uid(account)))?.total_xp ?? 0;
	const own = (account: TestAccount) =>
		createBuilder<SoverixOwnLevelResponse>(harness, account.token).get('/users/@me/soverix-level').execute();
	const raw = (account: TestAccount | null, path: string) =>
		createBuilder(harness, account?.token ?? '')
			.get(path)
			.executeRaw();
	/** Alice and Bob talk: Alice first (alone, no XP), then Bob (paid). */
	const conversation = async () => {
		await say(alice, 'hello everybody in here');
		await say(bob, 'hi alice, how are you doing');
	};

	beforeEach(async () => {
		harness = await createApiTestHarness();
		store = new MemorySoverixLevelHotStore();
		setSoverixLevelHotStore(store);
		clearSoverixLevelConfigCache();
		await setSoverixLevelTuning(TUNING);
		await setSoverixLevelMode('on');
		const setup = await setupTestGuildWithMembers(harness, 2);
		owner = setup.owner;
		[alice, bob] = setup.members as [TestAccount, TestAccount];
		channelId = setup.systemChannel.id;
		guildId = setup.guild.id;
		dispatchPresence = vi.spyOn(getGatewayService(), 'dispatchPresence');
	});
	afterEach(async () => {
		dispatchPresence?.mockRestore();
		setSoverixLevelHotStore(null);
		clearSoverixLevelConfigCache();
		await harness?.shutdown();
	});

	test('is off by default: nothing counts and the endpoints refuse', async () => {
		await setSoverixLevelMode('off');
		await conversation();
		expect(await total(bob)).toBe(0);
		expect((await raw(bob, '/users/@me/soverix-level')).response.status).toBe(403);
		const config = await createBuilder<{enabled: boolean}>(harness, bob.token).get('/soverix/levels/config').execute();
		expect(config.enabled).toBe(false);
	});

	test('answers 401 without a session', async () => {
		for (const path of [
			'/soverix/levels/config',
			'/users/@me/soverix-level',
			'/soverix/levels/leaderboard',
			`/soverix/levels/users/${bob.userId}/card`,
			`/soverix/levels/users/${bob.userId}/profile`,
		]) {
			expect((await raw(null, path)).response.status).toBe(401);
		}
	});

	test('pays a message in a conversation, then keeps the cooldown', async () => {
		await conversation();
		expect(await total(alice)).toBe(0);
		const paid = await total(bob);
		expect(paid).toBeGreaterThanOrEqual(10);
		expect(paid).toBeLessThanOrEqual(15);
		await say(bob, 'another message right after that one');
		expect(await total(bob)).toBe(paid);
		const level = await own(bob);
		expect(level).toMatchObject({total_xp: paid, level: 0, next_level_xp: 100, rank: 1, would_be_rank: null});
		expect(level.settings).toEqual({show_on_profile: true, show_on_leaderboard: true, levelup_notify: true});
	});

	test('does not pay short messages or direct messages', async () => {
		await say(alice, 'hello everybody in here');
		await say(bob, 'ok');
		expect(await total(bob)).toBe(0);
		const dm = await createDmChannel(harness, bob.token, alice.userId);
		await say(alice, 'a direct message to bob here', dm.id);
		await say(bob, 'and a direct answer to alice', dm.id);
		expect(await total(bob)).toBe(0);
	});

	test('needs three members who are not bots', async () => {
		const small = await setupTestGuildWithMembers(harness, 1);
		const [member] = small.members as [TestAccount];
		await say(small.owner, 'hello my small little guild', small.systemChannel.id);
		await say(member, 'hello to you too, owner', small.systemChannel.id);
		expect(await total(member)).toBe(0);
		const third = await createTestAccount(harness);
		const invite = await createChannelInvite(harness, small.owner.token, small.systemChannel.id);
		await acceptInvite(harness, third.token, invite.code);
		// Messages from before were not counted at all, not even as activity: the owner writes again.
		await say(small.owner, 'welcome to the guild, third', small.systemChannel.id);
		await say(third, 'now there are three of us', small.systemChannel.id);
		expect(await total(third)).toBeGreaterThan(0);
	});

	test('counts in shadow mode but shows nothing', async () => {
		await setSoverixLevelMode('shadow');
		await conversation();
		expect(await total(bob)).toBeGreaterThan(0);
		expect((await raw(bob, '/users/@me/soverix-level')).response.status).toBe(403);
		expect((await raw(bob, '/soverix/levels/leaderboard')).response.status).toBe(403);
		expect(dispatchPresence.mock.calls.some(([call]) => (call.event as string) === SOVERIX_LEVEL_UP_EVENT)).toBe(false);
	});

	test('keeps the shadow XP when the mode goes on', async () => {
		await setSoverixLevelMode('shadow');
		await conversation();
		const counted = await total(bob);
		await setSoverixLevelMode('on');
		expect((await own(bob)).total_xp).toBe(counted);
	});

	test('tells the user about a new level, and only them', async () => {
		await adjustSoverixXp({actorId: uid(owner), userId: uid(bob), delta: 95, reason: 'test'});
		await conversation();
		const events = dispatchPresence.mock.calls.filter(([call]) => (call.event as string) === SOVERIX_LEVEL_UP_EVENT);
		expect(events).toHaveLength(1);
		expect(events[0]![0].userId).toBe(uid(bob));
		expect(events[0]![0].data).toMatchObject({level: 1, previous_level: 0});
	});

	test('sends no level-up event when the user turned it off', async () => {
		await createBuilder(harness, bob.token).patch('/users/@me/soverix-level').body({levelup_notify: false}).execute();
		await adjustSoverixXp({actorId: uid(owner), userId: uid(bob), delta: 95, reason: 'test'});
		await conversation();
		expect(dispatchPresence.mock.calls.some(([call]) => (call.event as string) === SOVERIX_LEVEL_UP_EVENT)).toBe(false);
	});

	test('shows rank cards of listed users only, with one answer for every other case', async () => {
		await conversation();
		const card = await createBuilder<SoverixRankCardResponse>(harness, alice.token)
			.get(`/soverix/levels/users/${bob.userId}/card`)
			.execute();
		expect(card).toMatchObject({rank: 1, user: {id: bob.userId}});
		await createBuilder(harness, bob.token)
			.patch('/users/@me/soverix-level')
			.body({show_on_leaderboard: false})
			.execute();
		const hidden = await raw(alice, `/soverix/levels/users/${bob.userId}/card`);
		const unknown = await raw(alice, '/soverix/levels/users/123456789012345678/card');
		expect(hidden.response.status).toBe(404);
		expect(unknown.response.status).toBe(404);
		expect((hidden.json as {code: string}).code).toBe(SoverixLevelErrorCodes.NOT_PUBLIC);
		expect(hidden.json).toEqual(unknown.json);
		const ownCard = await createBuilder<SoverixRankCardResponse>(harness, bob.token)
			.get(`/soverix/levels/users/${bob.userId}/card`)
			.execute();
		expect(ownCard).toMatchObject({hidden: true, rank: 1});
		expect((await own(bob)).would_be_rank).toBe(1);
		const board = await createBuilder<SoverixLeaderboardResponse>(harness, alice.token)
			.get('/soverix/levels/leaderboard')
			.execute();
		expect(board.entries).toEqual([]);
	});

	test('shows the profile level unless the user hides it', async () => {
		await conversation();
		expect((await raw(alice, `/soverix/levels/users/${bob.userId}/profile`)).response.status).toBe(200);
		await createBuilder(harness, bob.token).patch('/users/@me/soverix-level').body({show_on_profile: false}).execute();
		expect((await raw(alice, `/soverix/levels/users/${bob.userId}/profile`)).response.status).toBe(404);
		await say(alice, 'still talking to bob over here');
		expect(await total(alice)).toBeGreaterThan(0);
	});

	test('lists the leaderboard, more XP first', async () => {
		await adjustSoverixXp({actorId: uid(owner), userId: uid(alice), delta: 500, reason: 'test'});
		await adjustSoverixXp({actorId: uid(owner), userId: uid(bob), delta: 200, reason: 'test'});
		const board = await createBuilder<SoverixLeaderboardResponse>(harness, owner.token)
			.get('/soverix/levels/leaderboard?page=1')
			.execute();
		expect(board.entries.map((entry) => [entry.rank, entry.user.id, entry.total_xp, entry.level])).toEqual([
			[1, alice.userId, 500, 3],
			[2, bob.userId, 200, 1],
		]);
		expect(board).toMatchObject({page: 1, page_count: 1, page_size: 50});
	});

	test('lets staff exclude a user: no XP and off the leaderboard, XP kept', async () => {
		await adjustSoverixXp({actorId: uid(owner), userId: uid(bob), delta: 50, reason: 'test'});
		await setSoverixLevelExclusion({actorId: uid(owner), userId: uid(bob), excluded: true, reason: 'farming'});
		await conversation();
		expect(await total(bob)).toBe(50);
		expect(await store.leaderboardRank(bob.userId)).toBeNull();
		expect((await raw(alice, `/soverix/levels/users/${bob.userId}/card`)).response.status).toBe(404);
		await setSoverixLevelExclusion({actorId: uid(owner), userId: uid(bob), excluded: false, reason: 'ok'});
		expect(await store.leaderboardRank(bob.userId)).toBe(0);
		const adjustments = await repo.listAdjustments(uid(bob));
		expect(adjustments.map((entry) => entry.kind)).toEqual(['include', 'exclude', 'delta']);
	});

	test('never takes a total below zero, and resets it', async () => {
		await adjustSoverixXp({actorId: uid(owner), userId: uid(bob), delta: 30, reason: 'test'});
		expect((await adjustSoverixXp({actorId: uid(owner), userId: uid(bob), delta: -100, reason: 'x'})).total_after).toBe(
			0,
		);
		await adjustSoverixXp({actorId: uid(owner), userId: uid(bob), delta: 30, reason: 'test'});
		expect((await adjustSoverixXp({actorId: uid(owner), userId: uid(bob), reset: true, reason: 'x'})).total_after).toBe(
			0,
		);
		expect(await store.leaderboardRank(bob.userId)).toBeNull();
	});

	test('shows staff the daily rows and adjustments of a user as plain JSON', async () => {
		await conversation();
		await adjustSoverixXp({actorId: uid(owner), userId: uid(bob), delta: 5, reason: 'test'});
		const detail = JSON.parse(JSON.stringify(await getSoverixLevelAdminUser(uid(bob))));
		expect(detail.daily).toHaveLength(1);
		expect(detail.daily[0].msg_xp).toBeGreaterThan(0);
		expect(detail.daily[0]).not.toHaveProperty('user_id');
		expect(detail.adjustments.map((entry: {kind: string}) => entry.kind)).toEqual(['delta']);
	});

	test('lists the top earners and rebuilds the leaderboard from the rows', async () => {
		await conversation();
		const anomalies = await getSoverixLevelAnomalies();
		expect(anomalies.top_xp_24h.map((entry) => entry.user_id)).toEqual([bob.userId]);
		await store.clearLeaderboard();
		expect(await rebuildSoverixLeaderboard()).toEqual({users: 1, listed: 1});
		expect(await store.leaderboardRank(bob.userId)).toBe(0);
	});

	test('deletes everything of a user, and exports it before', async () => {
		await conversation();
		const files = await collectSoverixUserData(uid(bob));
		const levels = files.find((file) => file.name === 'soverix/levels.json');
		expect(levels?.data).toMatchObject({total_xp: await total(bob), excluded: false});
		await deleteSoverixLevelData(uid(bob));
		expect(await repo.getLevel(uid(bob))).toBeNull();
		expect(await repo.listDaily(uid(bob))).toEqual([]);
		expect(await store.leaderboardRank(bob.userId)).toBeNull();
		expect(await collectSoverixUserData(uid(bob))).toEqual([]);
		expect(guildId).toBeTruthy();
	});
});
