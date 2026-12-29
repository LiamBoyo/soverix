// SPDX-License-Identifier: AGPL-3.0-or-later

import {type ChildProcess, spawn, spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {
	MemorySoverixLevelHotStore,
	type MessageGateInput,
	type SoverixLevelHotStore,
	ValkeySoverixLevelHotStore,
} from '@app/api/soverix_levels/SoverixLevelHotStore';
import {utcDay} from '@app/api/soverix_levels/SoverixLevelRules';
import Redis from 'ioredis';
import {afterAll, beforeAll, beforeEach, describe, expect, test} from 'vitest';

/*
 * One contract for both stores: the memory store follows the Lua scripts of the Valkey store. The Valkey run needs a
 * local redis-server or valkey-server binary and is skipped without one.
 */

const NOW = Date.UTC(2027, 0, 10, 12);

function message(overrides: Partial<MessageGateInput> = {}): MessageGateInput {
	return {
		userId: '1',
		channelId: '100',
		nowMs: NOW,
		day: '20270110',
		dayExpiresAt: Math.floor(NOW / 1000) + 86_400,
		contentHash: `h${Math.random()}`,
		short: false,
		xp: 12,
		cooldownSeconds: 60,
		dailyCap: 1000,
		repeatWindow: 5,
		conversationWindowMs: 15 * 60_000,
		...overrides,
	};
}

function contract(name: string, create: () => Promise<SoverixLevelHotStore>, reset: () => Promise<void>) {
	describe(name, () => {
		let store: SoverixLevelHotStore;
		beforeEach(async () => {
			await reset();
			store = await create();
		});

		test('pays nothing to someone alone in the channel, then pays when someone else wrote', async () => {
			expect((await store.gateMessage(message())).reason).toBe('alone');
			await store.gateMessage(message({userId: '2', nowMs: NOW + 1000}));
			const paid = await store.gateMessage(message({nowMs: NOW + 2000}));
			expect(paid).toEqual({granted: 12, reason: 'ok', dayTotal: 12});
		});

		test('adds up the week of a server home for listed members only', async () => {
			const today = utcDay(Date.now());
			const yesterday = utcDay(Date.now() - 24 * 60 * 60_000);
			await store.setLeaderboardScore('1', 5);
			await store.setLeaderboardScore('2', 9000);
			await store.addHomeActivity('7', today, [
				{userId: '1', xp: 10},
				{userId: '2', xp: 15},
				{userId: '3', xp: 99},
			]);
			await store.addHomeActivity('7', yesterday, [{userId: '1', xp: 10}]);
			await store.addHomeActivity('8', today, [{userId: '1', xp: 500}]);
			const week = (viewer: string, limit = 10) => store.homeWeek('7', [today, yesterday], limit, viewer);
			expect(await week('3')).toEqual({
				top: [
					{userId: '1', xp: 20},
					{userId: '2', xp: 15},
				],
				ownXp: 99,
			});
			expect(await week('4', 1)).toEqual({top: [{userId: '1', xp: 20}], ownXp: null});
			expect(await store.homeActivityOf('7', '1')).toEqual([
				{day: today, xp: 10},
				{day: yesterday, xp: 10},
			]);
			await store.forgetHomeMember('7', '1');
			expect(await store.homeActivityOf('7', '1')).toEqual([]);
			expect(await store.homeActivityOf('8', '1')).toHaveLength(1);
			await store.clearHomeActivity('7');
			expect(await week('3')).toEqual({top: [], ownXp: null});
		});

		test('lists the newcomers of a server home, newest first', async () => {
			await store.addHomeNewcomer('7', '1', NOW - 9 * 24 * 60 * 60_000);
			await store.addHomeNewcomer('7', '2', NOW - 1000);
			await store.addHomeNewcomer('7', '3', NOW);
			expect(await store.homeNewcomers('7', 0, 10)).toEqual(['3', '2']);
			expect(await store.homeNewcomers('7', NOW, 10)).toEqual(['3']);
			expect(await store.homeNewcomers('7', 0, 1)).toEqual(['3']);
			await store.forgetHomeMember('7', '3');
			expect(await store.homeNewcomers('7', 0, 10)).toEqual(['2']);
			await store.clearHomeNewcomers('7');
			expect(await store.homeNewcomers('7', 0, 10)).toEqual([]);
		});

		test('keeps a cooldown after a paid message only', async () => {
			await store.gateMessage(message({userId: '2'}));
			expect((await store.gateMessage(message({short: true}))).reason).toBe('short');
			expect((await store.gateMessage(message())).reason).toBe('ok');
			expect((await store.gateMessage(message())).reason).toBe('cooldown');
		});

		test('refuses a repeat of one of the last messages', async () => {
			await store.gateMessage(message({userId: '2'}));
			await store.gateMessage(message({contentHash: 'same', short: true}));
			expect((await store.gateMessage(message({contentHash: 'same'}))).reason).toBe('repeat');
		});

		test('forgets hashes beyond the repeat window', async () => {
			await store.gateMessage(message({userId: '2'}));
			await store.gateMessage(message({contentHash: 'old', short: true}));
			for (let index = 0; index < 5; index++) await store.gateMessage(message({short: true}));
			expect((await store.gateMessage(message({contentHash: 'old'}))).reason).toBe('ok');
		});

		test('cuts the last credit at the daily cap, then pays nothing', async () => {
			await store.gateMessage(message({userId: '2'}));
			const cut = await store.gateMessage(message({dailyCap: 5}));
			expect(cut).toEqual({granted: 5, reason: 'ok', dayTotal: 5});
			const next = await store.gateMessage(message({dailyCap: 5, userId: '1', channelId: '100', cooldownSeconds: 10}));
			expect(next.reason === 'cooldown' || next.reason === 'cap').toBe(true);
		});

		test('pays a voice minute once', async () => {
			const voice = {userId: '1', minute: 7, day: '20270110', dayExpiresAt: NOW / 1000 + 86_400, xp: 3, dailyCap: 4};
			expect(await store.gateVoice(voice)).toEqual({granted: 3, reason: 'ok', dayTotal: 3});
			expect((await store.gateVoice(voice)).reason).toBe('dup');
			expect(await store.gateVoice({...voice, minute: 8})).toEqual({granted: 1, reason: 'ok', dayTotal: 4});
			expect((await store.gateVoice({...voice, minute: 9})).reason).toBe('cap');
		});

		test('ranks the leaderboard', async () => {
			await store.setLeaderboardScore('a', 300);
			await store.setLeaderboardScore('b', 100);
			await store.setLeaderboardScore('c', 200);
			expect(await store.leaderboardRank('a')).toBe(0);
			expect(await store.leaderboardRank('b')).toBe(2);
			expect(await store.leaderboardRank('nobody')).toBeNull();
			expect(await store.countAbove(150)).toBe(2);
			expect(await store.leaderboardSize()).toBe(3);
			expect(await store.leaderboardRange(0, 1)).toEqual([
				{userId: 'a', score: 300},
				{userId: 'c', score: 200},
			]);
			await store.removeFromLeaderboard('a');
			expect(await store.leaderboardRank('c')).toBe(0);
		});

		test('sums hourly gains and cap days', async () => {
			await store.addGain('2027011010', 'a', 10);
			await store.addGain('2027011011', 'a', 5);
			await store.addGain('2027011011', 'b', 12);
			expect(await store.topGains(['2027011010', '2027011011'], 10)).toEqual([
				{userId: 'a', xp: 15},
				{userId: 'b', xp: 12},
			]);
			await store.markCapHit('20270110', 'msg', 'a');
			await store.markCapHit('20270110', 'voice', 'a');
			await store.markCapHit('20270109', 'msg', 'a');
			await store.markCapHit('20270110', 'msg', 'b');
			expect(await store.topCapHits(['20270110', '20270109'], 10)).toEqual([
				{userId: 'a', days: 2},
				{userId: 'b', days: 1},
			]);
			expect(await store.countCapHits('20270110', 'msg')).toBe(2);
		});

		test('locks, and forgets a user', async () => {
			const token = await store.lock('x', 5000);
			expect(token).not.toBeNull();
			expect(await store.lock('x', 5000)).toBeNull();
			await store.unlock('x', 'wrong');
			expect(await store.lock('x', 5000)).toBeNull();
			await store.unlock('x', token!);
			expect(await store.lock('x', 5000)).not.toBeNull();
			await store.setLeaderboardScore('a', 1);
			await store.setTotal('a', 1);
			await store.forgetUser('a');
			expect(await store.leaderboardRank('a')).toBeNull();
			expect(await store.countTotals()).toBe(0);
		});
	});
}

const memory = new MemorySoverixLevelHotStore();
contract(
	'memory hot store',
	async () => memory,
	async () => memory.reset(),
);

describe('memory hot store expiry', () => {
	test('lets the cooldown and the channel window run out', async () => {
		let now = NOW;
		const store = new MemorySoverixLevelHotStore(() => now);
		await store.gateMessage(message({userId: '2'}));
		expect((await store.gateMessage(message())).reason).toBe('ok');
		now += 61_000;
		expect((await store.gateMessage(message({nowMs: now}))).reason).toBe('ok');
		now += 16 * 60_000;
		expect((await store.gateMessage(message({nowMs: now}))).reason).toBe('alone');
	});
});

function findServer(): string | null {
	for (const binary of ['valkey-server', 'redis-server']) {
		if (spawnSync('which', [binary]).status === 0) return binary;
	}
	return null;
}

async function freePort(): Promise<number> {
	return await new Promise((resolve) => {
		const server = createServer();
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			server.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
		});
	});
}

const serverBinary = findServer();
describe.runIf(serverBinary !== null)('valkey hot store', () => {
	let child: ChildProcess;
	let redis: Redis;
	let dir: string;
	beforeAll(async () => {
		const port = await freePort();
		dir = mkdtempSync(path.join(tmpdir(), 'svx-lvl-'));
		child = spawn(serverBinary!, ['--port', String(port), '--save', '', '--appendonly', 'no', '--dir', dir], {
			stdio: 'ignore',
		});
		redis = new Redis(port, '127.0.0.1', {maxRetriesPerRequest: 20, retryStrategy: () => 50});
		redis.on('error', () => undefined);
		await redis.ping();
	});
	afterAll(async () => {
		await redis?.quit();
		child?.kill();
		rmSync(dir, {recursive: true, force: true});
	});
	contract(
		'valkey',
		async () => new ValkeySoverixLevelHotStore(redis),
		async () => {
			await redis.flushall();
		},
	);
});
