// SPDX-License-Identifier: AGPL-3.0-or-later

import {Config} from '@app/api/Config';
import {Logger} from '@app/api/Logger';
import {lastUtcDays} from '@app/api/soverix_levels/SoverixLevelRules';
import Redis from 'ioredis';

/*
 * The fast, shared part of LevelUP: cooldowns, daily counters, recent message hashes, channel activity and the
 * leaderboard. The upstream KV client has no INCRBY/ZREVRANK/Lua, so this module keeps its own connection to the
 * same Valkey (FLUXER_KV_URL). Every decision on a message or a voice minute is one Lua script, so several API and
 * worker processes stay correct. Everything here can be rebuilt from the KV rows (admin: rebuild leaderboard).
 *
 * Tests inject MemorySoverixLevelHotStore, which follows the scripts step by step; SoverixLevelHotStore.test.ts
 * runs the same checks on both against a local redis-server when one is installed.
 */

export type MessageGateReason = 'ok' | 'repeat' | 'short' | 'alone' | 'cooldown' | 'cap';
export type VoiceGateReason = 'ok' | 'dup' | 'cap';

export interface MessageGateInput {
	userId: string;
	channelId: string;
	nowMs: number;
	/** YYYYMMDD, UTC. */
	day: string;
	/** Unix seconds when the daily counter may go. */
	dayExpiresAt: number;
	/** Hash of the normalized content, '' when there is no text to compare. */
	contentHash: string;
	/** The content is under the minimum. The message still counts as activity in the channel. */
	short: boolean;
	/** The rolled XP for this message, before the cap. */
	xp: number;
	cooldownSeconds: number;
	dailyCap: number;
	repeatWindow: number;
	conversationWindowMs: number;
}

export interface GateResult<R extends string> {
	granted: number;
	reason: R;
	/** The daily counter after this call. */
	dayTotal: number;
}

export interface VoiceGateInput {
	userId: string;
	/** Minute number since the Unix epoch: the same minute never pays twice. */
	minute: number;
	day: string;
	dayExpiresAt: number;
	xp: number;
	dailyCap: number;
}

/** One week of a community, for its home page. Only whoever is on the leaderboard is in `top`. */
export interface SoverixHomeWeek {
	/** Highest first. */
	top: Array<{userId: string; xp: number}>;
	/** XP of the viewer, also when they hide. null: none. */
	ownXp: number | null;
}

export interface SoverixLevelHotStore {
	readonly kind: 'valkey' | 'memory';
	gateMessage(input: MessageGateInput): Promise<GateResult<MessageGateReason>>;
	gateVoice(input: VoiceGateInput): Promise<GateResult<VoiceGateReason>>;
	/** Leaderboard: only visible, not excluded users with XP. */
	setLeaderboardScore(userId: string, score: number): Promise<void>;
	removeFromLeaderboard(userId: string): Promise<void>;
	/** 0-based place, null when not on the leaderboard. */
	leaderboardRank(userId: string): Promise<number | null>;
	/** How many entries have a higher score. */
	countAbove(score: number): Promise<number>;
	leaderboardSize(): Promise<number>;
	/** Highest first. */
	leaderboardRange(start: number, stop: number): Promise<Array<{userId: string; score: number}>>;
	clearLeaderboard(): Promise<void>;
	/** Every user with XP and their total, hidden and excluded ones too (admin statistics). */
	setTotal(userId: string, totalXp: number): Promise<void>;
	removeTotal(userId: string): Promise<void>;
	listTotals(limit: number): Promise<Array<{userId: string; total: number}>>;
	countTotals(): Promise<number>;
	/** Hourly gains for the anomaly list. `hour` is YYYYMMDDHH, UTC. */
	addGain(hour: string, userId: string, xp: number): Promise<void>;
	/** Sum of the given hours, highest first. */
	topGains(hours: Array<string>, limit: number): Promise<Array<{userId: string; xp: number}>>;
	/** Users who reached a daily cap on `day` (YYYYMMDD). */
	markCapHit(day: string, source: 'msg' | 'voice', userId: string): Promise<void>;
	/** How many of the given days each user reached a cap, highest first. */
	topCapHits(days: Array<string>, limit: number): Promise<Array<{userId: string; days: number}>>;
	countCapHits(day: string, source: 'msg' | 'voice'): Promise<number>;
	/** Guild eligibility cache: true/false, or null when not cached. */
	getGuildOk(guildId: string): Promise<boolean | null>;
	setGuildOk(guildId: string, ok: boolean, ttlSeconds: number): Promise<void>;
	clearGuildOk(guildId: string): Promise<void>;
	/** Server home: XP earned in one community, per UTC day. The days go on their own after the week. */
	addHomeActivity(guildId: string, day: string, gains: ReadonlyArray<{userId: string; xp: number}>): Promise<void>;
	/**
	 * Adds up the days. The leaderboard decides who is listed, so hiding or an exclusion works at once, and a lost
	 * leaderboard lists nobody.
	 */
	homeWeek(guildId: string, days: Array<string>, limit: number, viewerId: string): Promise<SoverixHomeWeek>;
	/** What is still kept of one member, newest day first. */
	homeActivityOf(guildId: string, userId: string): Promise<Array<{day: string; xp: number}>>;
	clearHomeActivity(guildId: string): Promise<void>;
	addHomeNewcomer(guildId: string, userId: string, joinedMs: number): Promise<void>;
	/** Newest first. */
	homeNewcomers(guildId: string, sinceMs: number, limit: number): Promise<Array<string>>;
	clearHomeNewcomers(guildId: string): Promise<void>;
	forgetHomeMember(guildId: string, userId: string): Promise<void>;
	/** Account deletion: every key of the user. */
	forgetUser(userId: string): Promise<void>;
	/** Short lock (SET NX PX). Returns a token to release with, or null. */
	lock(name: string, ttlMs: number): Promise<string | null>;
	unlock(name: string, token: string): Promise<void>;
}

const P = 'svx:lvl:';
export const SoverixLevelKeys = {
	channel: (channelId: string) => `${P}ch:${channelId}`,
	recent: (userId: string) => `${P}recent:${userId}`,
	cooldown: (userId: string) => `${P}cd:${userId}`,
	day: (day: string, source: 'msg' | 'voice', userId: string) => `${P}day:${day}:${source}:${userId}`,
	voiceTick: (userId: string, minute: number) => `${P}vt:${userId}:${minute}`,
	leaderboard: `${P}lb`,
	totals: `${P}all`,
	gain: (hour: string) => `${P}gain:${hour}`,
	capDay: (day: string) => `${P}cap:${day}`,
	capDaySource: (day: string, source: 'msg' | 'voice') => `${P}cap:${day}:${source}`,
	guildOk: (guildId: string) => `${P}guild:${guildId}:ok`,
	lock: (name: string) => `${P}lock:${name}`,
	homeActivity: (guildId: string, day: string) => `svx:home:act:${guildId}:${day}`,
	homeNewcomers: (guildId: string) => `svx:home:join:${guildId}`,
};

/** Recent hashes live a week; channel activity lives as long as the conversation window. */
const RECENT_TTL_SECONDS = 7 * 24 * 60 * 60;
const GAIN_TTL_SECONDS = 26 * 60 * 60;
const CAP_DAY_TTL_SECONDS = 32 * 24 * 60 * 60;
const VOICE_TICK_TTL_SECONDS = 120;
const HOME_TTL_DAYS = 8;
const HOME_TTL_SECONDS = HOME_TTL_DAYS * 24 * 60 * 60;

/** Every day that can still have a key: one more than the lifetime, for a write around midnight. */
const homeActivityKeys = (guildId: string, nowMs: number) =>
	lastUtcDays(nowMs, HOME_TTL_DAYS + 1).map((day) => ({day, key: SoverixLevelKeys.homeActivity(guildId, day)}));

const MESSAGE_SCRIPT = `
local ch, recent, cd, day = KEYS[1], KEYS[2], KEYS[3], KEYS[4]
local uid = ARGV[1]
local now = tonumber(ARGV[2])
local window = tonumber(ARGV[3])
local hash = ARGV[4]
local short = ARGV[5] == '1'
local xp = tonumber(ARGV[6])
local cooldown = tonumber(ARGV[7])
local cap = tonumber(ARGV[8])
local dayExpire = tonumber(ARGV[9])
local repeatWindow = tonumber(ARGV[10])
local recentTtl = tonumber(ARGV[11])
redis.call('ZREMRANGEBYSCORE', ch, '-inf', '(' .. tostring(now - window))
local others = redis.call('ZCARD', ch)
if redis.call('ZSCORE', ch, uid) then others = others - 1 end
redis.call('ZADD', ch, now, uid)
redis.call('PEXPIRE', ch, window)
local repeated = false
if hash ~= '' then
  local list = redis.call('LRANGE', recent, 0, repeatWindow - 1)
  for _, h in ipairs(list) do
    if h == hash then repeated = true end
  end
  redis.call('LPUSH', recent, hash)
  redis.call('LTRIM', recent, 0, repeatWindow - 1)
  redis.call('EXPIRE', recent, recentTtl)
end
local dayTotal = tonumber(redis.call('GET', day) or '0')
if repeated then return {0, 'repeat', dayTotal} end
if short then return {0, 'short', dayTotal} end
if others < 1 then return {0, 'alone', dayTotal} end
if redis.call('EXISTS', cd) == 1 then return {0, 'cooldown', dayTotal} end
if dayTotal >= cap then return {0, 'cap', dayTotal} end
local grant = math.min(xp, cap - dayTotal)
dayTotal = redis.call('INCRBY', day, grant)
redis.call('EXPIREAT', day, dayExpire)
redis.call('SET', cd, '1', 'EX', cooldown)
return {grant, 'ok', dayTotal}
`;

const VOICE_SCRIPT = `
if not redis.call('SET', KEYS[1], '1', 'NX', 'EX', tonumber(ARGV[4])) then return {0, 'dup', 0} end
local xp = tonumber(ARGV[1])
local cap = tonumber(ARGV[2])
local dayTotal = tonumber(redis.call('GET', KEYS[2]) or '0')
if dayTotal >= cap then return {0, 'cap', dayTotal} end
local grant = math.min(xp, cap - dayTotal)
dayTotal = redis.call('INCRBY', KEYS[2], grant)
redis.call('EXPIREAT', KEYS[2], tonumber(ARGV[3]))
return {grant, 'ok', dayTotal}
`;

const UNLOCK_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0
`;

function randomToken(): string {
	return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

/** Valkey order of ZREVRANGE: higher score first, on a tie the larger member first. */
function byScoreDesc(a: [string, number], b: [string, number]): number {
	if (a[1] !== b[1]) return b[1] - a[1];
	if (a[0] === b[0]) return 0;
	return a[0] < b[0] ? 1 : -1;
}

function toPairs(flat: Array<string>): Array<[string, number]> {
	const pairs: Array<[string, number]> = [];
	for (let index = 0; index + 1 < flat.length; index += 2) pairs.push([flat[index]!, Number(flat[index + 1])]);
	return pairs;
}

export class ValkeySoverixLevelHotStore implements SoverixLevelHotStore {
	readonly kind = 'valkey' as const;

	constructor(private readonly redis: Redis) {}

	async gateMessage(input: MessageGateInput): Promise<GateResult<MessageGateReason>> {
		const result = (await this.redis.eval(
			MESSAGE_SCRIPT,
			4,
			SoverixLevelKeys.channel(input.channelId),
			SoverixLevelKeys.recent(input.userId),
			SoverixLevelKeys.cooldown(input.userId),
			SoverixLevelKeys.day(input.day, 'msg', input.userId),
			input.userId,
			input.nowMs,
			input.conversationWindowMs,
			input.contentHash,
			input.short ? '1' : '0',
			input.xp,
			input.cooldownSeconds,
			input.dailyCap,
			input.dayExpiresAt,
			input.repeatWindow,
			RECENT_TTL_SECONDS,
		)) as [number, MessageGateReason, number];
		return {granted: Number(result[0]), reason: result[1], dayTotal: Number(result[2])};
	}

	async gateVoice(input: VoiceGateInput): Promise<GateResult<VoiceGateReason>> {
		const result = (await this.redis.eval(
			VOICE_SCRIPT,
			2,
			SoverixLevelKeys.voiceTick(input.userId, input.minute),
			SoverixLevelKeys.day(input.day, 'voice', input.userId),
			input.xp,
			input.dailyCap,
			input.dayExpiresAt,
			VOICE_TICK_TTL_SECONDS,
		)) as [number, VoiceGateReason, number];
		return {granted: Number(result[0]), reason: result[1], dayTotal: Number(result[2])};
	}

	async setLeaderboardScore(userId: string, score: number): Promise<void> {
		await this.redis.zadd(SoverixLevelKeys.leaderboard, score, userId);
	}

	async removeFromLeaderboard(userId: string): Promise<void> {
		await this.redis.zrem(SoverixLevelKeys.leaderboard, userId);
	}

	async leaderboardRank(userId: string): Promise<number | null> {
		return await this.redis.zrevrank(SoverixLevelKeys.leaderboard, userId);
	}

	async countAbove(score: number): Promise<number> {
		return await this.redis.zcount(SoverixLevelKeys.leaderboard, `(${score}`, '+inf');
	}

	async leaderboardSize(): Promise<number> {
		return await this.redis.zcard(SoverixLevelKeys.leaderboard);
	}

	async leaderboardRange(start: number, stop: number): Promise<Array<{userId: string; score: number}>> {
		const flat = await this.redis.zrevrange(SoverixLevelKeys.leaderboard, start, stop, 'WITHSCORES');
		return toPairs(flat).map(([userId, score]) => ({userId, score}));
	}

	async clearLeaderboard(): Promise<void> {
		await this.redis.del(SoverixLevelKeys.leaderboard);
	}

	async setTotal(userId: string, totalXp: number): Promise<void> {
		if (totalXp > 0) await this.redis.zadd(SoverixLevelKeys.totals, totalXp, userId);
		else await this.redis.zrem(SoverixLevelKeys.totals, userId);
	}

	async removeTotal(userId: string): Promise<void> {
		await this.redis.zrem(SoverixLevelKeys.totals, userId);
	}

	async listTotals(limit: number): Promise<Array<{userId: string; total: number}>> {
		const flat = await this.redis.zrevrange(SoverixLevelKeys.totals, 0, limit - 1, 'WITHSCORES');
		return toPairs(flat).map(([userId, total]) => ({userId, total}));
	}

	async countTotals(): Promise<number> {
		return await this.redis.zcard(SoverixLevelKeys.totals);
	}

	async addGain(hour: string, userId: string, xp: number): Promise<void> {
		const key = SoverixLevelKeys.gain(hour);
		await this.redis.multi().zincrby(key, xp, userId).expire(key, GAIN_TTL_SECONDS).exec();
	}

	async topGains(hours: Array<string>, limit: number): Promise<Array<{userId: string; xp: number}>> {
		return (await this.unionTop(hours.map(SoverixLevelKeys.gain), limit)).map(([userId, xp]) => ({userId, xp}));
	}

	async markCapHit(day: string, source: 'msg' | 'voice', userId: string): Promise<void> {
		const both = SoverixLevelKeys.capDay(day);
		const bySource = SoverixLevelKeys.capDaySource(day, source);
		await this.redis
			.multi()
			.zadd(both, 1, userId)
			.expire(both, CAP_DAY_TTL_SECONDS)
			.sadd(bySource, userId)
			.expire(bySource, CAP_DAY_TTL_SECONDS)
			.exec();
	}

	async topCapHits(days: Array<string>, limit: number): Promise<Array<{userId: string; days: number}>> {
		return (await this.unionTop(days.map(SoverixLevelKeys.capDay), limit)).map(([userId, count]) => ({
			userId,
			days: count,
		}));
	}

	async countCapHits(day: string, source: 'msg' | 'voice'): Promise<number> {
		return await this.redis.scard(SoverixLevelKeys.capDaySource(day, source));
	}

	private async unionTop(keys: Array<string>, limit: number): Promise<Array<[string, number]>> {
		if (keys.length === 0) return [];
		const temp = `${P}tmp:${randomToken()}`;
		const results = await this.redis
			.multi()
			.zunionstore(temp, keys.length, ...keys)
			.zrevrange(temp, 0, limit - 1, 'WITHSCORES')
			.del(temp)
			.exec();
		return toPairs((results?.[1]?.[1] as Array<string> | undefined) ?? []);
	}

	async addHomeActivity(
		guildId: string,
		day: string,
		gains: ReadonlyArray<{userId: string; xp: number}>,
	): Promise<void> {
		const key = SoverixLevelKeys.homeActivity(guildId, day);
		const multi = this.redis.multi();
		for (const {userId, xp} of gains) multi.zincrby(key, xp, userId);
		await multi.expire(key, HOME_TTL_SECONDS).exec();
	}

	async homeWeek(guildId: string, days: Array<string>, limit: number, viewerId: string): Promise<SoverixHomeWeek> {
		const keys = days.map((day) => SoverixLevelKeys.homeActivity(guildId, day));
		const all = `${P}tmp:${randomToken()}`;
		const listed = `${P}tmp:${randomToken()}`;
		const results = await this.redis
			.multi()
			.zunionstore(all, keys.length, ...keys)
			.zinterstore(listed, 2, all, SoverixLevelKeys.leaderboard, 'WEIGHTS', 1, 0)
			.zrevrange(listed, 0, limit - 1, 'WITHSCORES')
			.zscore(all, viewerId)
			.del(all, listed)
			.exec();
		const own = results?.[3]?.[1] as string | null | undefined;
		return {
			top: toPairs((results?.[2]?.[1] as Array<string> | undefined) ?? []).map(([userId, xp]) => ({userId, xp})),
			ownXp: own ? Number(own) : null,
		};
	}

	async homeActivityOf(guildId: string, userId: string): Promise<Array<{day: string; xp: number}>> {
		const keys = homeActivityKeys(guildId, Date.now());
		const scores = await Promise.all(keys.map(({key}) => this.redis.zscore(key, userId)));
		return keys.flatMap(({day}, index) => (scores[index] ? [{day, xp: Number(scores[index])}] : []));
	}

	async clearHomeActivity(guildId: string): Promise<void> {
		await this.redis.del(...homeActivityKeys(guildId, Date.now()).map(({key}) => key));
	}

	async addHomeNewcomer(guildId: string, userId: string, joinedMs: number): Promise<void> {
		const key = SoverixLevelKeys.homeNewcomers(guildId);
		await this.redis
			.multi()
			.zadd(key, joinedMs, userId)
			.zremrangebyscore(key, '-inf', joinedMs - HOME_TTL_SECONDS * 1000)
			.expire(key, HOME_TTL_SECONDS)
			.exec();
	}

	async homeNewcomers(guildId: string, sinceMs: number, limit: number): Promise<Array<string>> {
		const key = SoverixLevelKeys.homeNewcomers(guildId);
		return await this.redis.zrevrangebyscore(key, '+inf', sinceMs, 'LIMIT', 0, limit);
	}

	async clearHomeNewcomers(guildId: string): Promise<void> {
		await this.redis.del(SoverixLevelKeys.homeNewcomers(guildId));
	}

	async forgetHomeMember(guildId: string, userId: string): Promise<void> {
		const multi = this.redis.multi().zrem(SoverixLevelKeys.homeNewcomers(guildId), userId);
		for (const {key} of homeActivityKeys(guildId, Date.now())) multi.zrem(key, userId);
		await multi.exec();
	}

	async getGuildOk(guildId: string): Promise<boolean | null> {
		const value = await this.redis.get(SoverixLevelKeys.guildOk(guildId));
		return value === null ? null : value === '1';
	}

	async setGuildOk(guildId: string, ok: boolean, ttlSeconds: number): Promise<void> {
		await this.redis.set(SoverixLevelKeys.guildOk(guildId), ok ? '1' : '0', 'EX', ttlSeconds);
	}

	async clearGuildOk(guildId: string): Promise<void> {
		await this.redis.del(SoverixLevelKeys.guildOk(guildId));
	}

	async forgetUser(userId: string): Promise<void> {
		await this.redis
			.multi()
			.zrem(SoverixLevelKeys.leaderboard, userId)
			.zrem(SoverixLevelKeys.totals, userId)
			.del(SoverixLevelKeys.recent(userId), SoverixLevelKeys.cooldown(userId))
			.exec();
		// Daily counters, gains and cap days expire on their own within 32 days; they hold only numbers.
	}

	async lock(name: string, ttlMs: number): Promise<string | null> {
		const token = randomToken();
		const ok = await this.redis.set(SoverixLevelKeys.lock(name), token, 'PX', ttlMs, 'NX');
		return ok === 'OK' ? token : null;
	}

	async unlock(name: string, token: string): Promise<void> {
		await this.redis.eval(UNLOCK_SCRIPT, 1, SoverixLevelKeys.lock(name), token);
	}
}

interface MemoryEntry {
	value: unknown;
	expiresAt: number | null;
}

/** Same behaviour as the Lua scripts, in memory. For tests only. */
export class MemorySoverixLevelHotStore implements SoverixLevelHotStore {
	readonly kind = 'memory' as const;
	private readonly entries = new Map<string, MemoryEntry>();

	constructor(private readonly now: () => number = () => Date.now()) {}

	reset(): void {
		this.entries.clear();
	}

	private read<T>(key: string): T | undefined {
		const entry = this.entries.get(key);
		if (!entry) return undefined;
		if (entry.expiresAt !== null && entry.expiresAt <= this.now()) {
			this.entries.delete(key);
			return undefined;
		}
		return entry.value as T;
	}

	private write(key: string, value: unknown, ttlMs: number | null = null): void {
		this.entries.set(key, {value, expiresAt: ttlMs === null ? null : this.now() + ttlMs});
	}

	private zset(key: string): Map<string, number> {
		let set = this.read<Map<string, number>>(key);
		if (!set) {
			set = new Map();
			this.write(key, set);
		}
		return set;
	}

	private expire(key: string, ttlMs: number): void {
		const entry = this.entries.get(key);
		if (entry) entry.expiresAt = this.now() + ttlMs;
	}

	private sorted(key: string): Array<[string, number]> {
		return [...(this.read<Map<string, number>>(key) ?? new Map<string, number>()).entries()].sort(byScoreDesc);
	}

	async gateMessage(input: MessageGateInput): Promise<GateResult<MessageGateReason>> {
		const ch = this.zset(SoverixLevelKeys.channel(input.channelId));
		for (const [member, score] of ch) if (score < input.nowMs - input.conversationWindowMs) ch.delete(member);
		const others = ch.size - (ch.has(input.userId) ? 1 : 0);
		ch.set(input.userId, input.nowMs);
		this.expire(SoverixLevelKeys.channel(input.channelId), input.conversationWindowMs);
		let repeated = false;
		if (input.contentHash !== '') {
			const key = SoverixLevelKeys.recent(input.userId);
			const list = this.read<Array<string>>(key) ?? [];
			repeated = list.slice(0, input.repeatWindow).includes(input.contentHash);
			this.write(key, [input.contentHash, ...list].slice(0, input.repeatWindow), RECENT_TTL_SECONDS * 1000);
		}
		const dayKey = SoverixLevelKeys.day(input.day, 'msg', input.userId);
		let dayTotal = this.read<number>(dayKey) ?? 0;
		const refuse = (reason: MessageGateReason) => ({granted: 0, reason, dayTotal});
		if (repeated) return refuse('repeat');
		if (input.short) return refuse('short');
		if (others < 1) return refuse('alone');
		if (this.read(SoverixLevelKeys.cooldown(input.userId)) !== undefined) return refuse('cooldown');
		if (dayTotal >= input.dailyCap) return refuse('cap');
		const granted = Math.min(input.xp, input.dailyCap - dayTotal);
		dayTotal += granted;
		this.write(dayKey, dayTotal, input.dayExpiresAt * 1000 - this.now());
		this.write(SoverixLevelKeys.cooldown(input.userId), 1, input.cooldownSeconds * 1000);
		return {granted, reason: 'ok', dayTotal};
	}

	async gateVoice(input: VoiceGateInput): Promise<GateResult<VoiceGateReason>> {
		const tick = SoverixLevelKeys.voiceTick(input.userId, input.minute);
		if (this.read(tick) !== undefined) return {granted: 0, reason: 'dup', dayTotal: 0};
		this.write(tick, 1, VOICE_TICK_TTL_SECONDS * 1000);
		const dayKey = SoverixLevelKeys.day(input.day, 'voice', input.userId);
		let dayTotal = this.read<number>(dayKey) ?? 0;
		if (dayTotal >= input.dailyCap) return {granted: 0, reason: 'cap', dayTotal};
		const granted = Math.min(input.xp, input.dailyCap - dayTotal);
		dayTotal += granted;
		this.write(dayKey, dayTotal, input.dayExpiresAt * 1000 - this.now());
		return {granted, reason: 'ok', dayTotal};
	}

	async setLeaderboardScore(userId: string, score: number): Promise<void> {
		this.zset(SoverixLevelKeys.leaderboard).set(userId, score);
	}

	async removeFromLeaderboard(userId: string): Promise<void> {
		this.zset(SoverixLevelKeys.leaderboard).delete(userId);
	}

	async leaderboardRank(userId: string): Promise<number | null> {
		const index = this.sorted(SoverixLevelKeys.leaderboard).findIndex(([member]) => member === userId);
		return index < 0 ? null : index;
	}

	async countAbove(score: number): Promise<number> {
		return this.sorted(SoverixLevelKeys.leaderboard).filter(([, value]) => value > score).length;
	}

	async leaderboardSize(): Promise<number> {
		return this.zset(SoverixLevelKeys.leaderboard).size;
	}

	async leaderboardRange(start: number, stop: number): Promise<Array<{userId: string; score: number}>> {
		return this.sorted(SoverixLevelKeys.leaderboard)
			.slice(start, stop + 1)
			.map(([userId, score]) => ({userId, score}));
	}

	async clearLeaderboard(): Promise<void> {
		this.entries.delete(SoverixLevelKeys.leaderboard);
	}

	async setTotal(userId: string, totalXp: number): Promise<void> {
		if (totalXp > 0) this.zset(SoverixLevelKeys.totals).set(userId, totalXp);
		else this.zset(SoverixLevelKeys.totals).delete(userId);
	}

	async removeTotal(userId: string): Promise<void> {
		this.zset(SoverixLevelKeys.totals).delete(userId);
	}

	async listTotals(limit: number): Promise<Array<{userId: string; total: number}>> {
		return this.sorted(SoverixLevelKeys.totals)
			.slice(0, limit)
			.map(([userId, total]) => ({userId, total}));
	}

	async countTotals(): Promise<number> {
		return this.zset(SoverixLevelKeys.totals).size;
	}

	async addGain(hour: string, userId: string, xp: number): Promise<void> {
		const set = this.zset(SoverixLevelKeys.gain(hour));
		set.set(userId, (set.get(userId) ?? 0) + xp);
		this.expire(SoverixLevelKeys.gain(hour), GAIN_TTL_SECONDS * 1000);
	}

	private unionTop(keys: Array<string>, limit: number): Array<[string, number]> {
		const sums = new Map<string, number>();
		for (const key of keys) {
			for (const [member, score] of this.read<Map<string, number>>(key) ?? []) {
				sums.set(member, (sums.get(member) ?? 0) + score);
			}
		}
		return [...sums.entries()].sort(byScoreDesc).slice(0, limit);
	}

	async topGains(hours: Array<string>, limit: number): Promise<Array<{userId: string; xp: number}>> {
		return this.unionTop(hours.map(SoverixLevelKeys.gain), limit).map(([userId, xp]) => ({userId, xp}));
	}

	async markCapHit(day: string, source: 'msg' | 'voice', userId: string): Promise<void> {
		this.zset(SoverixLevelKeys.capDay(day)).set(userId, 1);
		this.expire(SoverixLevelKeys.capDay(day), CAP_DAY_TTL_SECONDS * 1000);
		this.zset(SoverixLevelKeys.capDaySource(day, source)).set(userId, 1);
	}

	async topCapHits(days: Array<string>, limit: number): Promise<Array<{userId: string; days: number}>> {
		return this.unionTop(days.map(SoverixLevelKeys.capDay), limit).map(([userId, count]) => ({userId, days: count}));
	}

	async countCapHits(day: string, source: 'msg' | 'voice'): Promise<number> {
		return this.read<Map<string, number>>(SoverixLevelKeys.capDaySource(day, source))?.size ?? 0;
	}

	async addHomeActivity(
		guildId: string,
		day: string,
		gains: ReadonlyArray<{userId: string; xp: number}>,
	): Promise<void> {
		const key = SoverixLevelKeys.homeActivity(guildId, day);
		const set = this.zset(key);
		for (const {userId, xp} of gains) set.set(userId, (set.get(userId) ?? 0) + xp);
		this.expire(key, HOME_TTL_SECONDS * 1000);
	}

	async homeWeek(guildId: string, days: Array<string>, limit: number, viewerId: string): Promise<SoverixHomeWeek> {
		const keys = days.map((day) => SoverixLevelKeys.homeActivity(guildId, day));
		const all = this.unionTop(keys, Number.POSITIVE_INFINITY);
		const leaderboard = this.read<Map<string, number>>(SoverixLevelKeys.leaderboard);
		return {
			top: all
				.filter(([userId]) => leaderboard?.has(userId))
				.slice(0, limit)
				.map(([userId, xp]) => ({userId, xp})),
			ownXp: all.find(([userId]) => userId === viewerId)?.[1] ?? null,
		};
	}

	async homeActivityOf(guildId: string, userId: string): Promise<Array<{day: string; xp: number}>> {
		return homeActivityKeys(guildId, this.now()).flatMap(({day, key}) => {
			const xp = this.read<Map<string, number>>(key)?.get(userId);
			return xp ? [{day, xp}] : [];
		});
	}

	async clearHomeActivity(guildId: string): Promise<void> {
		for (const {key} of homeActivityKeys(guildId, this.now())) this.entries.delete(key);
	}

	async addHomeNewcomer(guildId: string, userId: string, joinedMs: number): Promise<void> {
		const key = SoverixLevelKeys.homeNewcomers(guildId);
		const set = this.zset(key);
		set.set(userId, joinedMs);
		for (const [member, score] of set) if (score <= joinedMs - HOME_TTL_SECONDS * 1000) set.delete(member);
		this.expire(key, HOME_TTL_SECONDS * 1000);
	}

	async homeNewcomers(guildId: string, sinceMs: number, limit: number): Promise<Array<string>> {
		return this.sorted(SoverixLevelKeys.homeNewcomers(guildId))
			.filter(([, joinedMs]) => joinedMs >= sinceMs)
			.slice(0, limit)
			.map(([userId]) => userId);
	}

	async clearHomeNewcomers(guildId: string): Promise<void> {
		this.entries.delete(SoverixLevelKeys.homeNewcomers(guildId));
	}

	async forgetHomeMember(guildId: string, userId: string): Promise<void> {
		this.read<Map<string, number>>(SoverixLevelKeys.homeNewcomers(guildId))?.delete(userId);
		for (const {key} of homeActivityKeys(guildId, this.now())) this.read<Map<string, number>>(key)?.delete(userId);
	}

	async getGuildOk(guildId: string): Promise<boolean | null> {
		return this.read<boolean>(SoverixLevelKeys.guildOk(guildId)) ?? null;
	}

	async setGuildOk(guildId: string, ok: boolean, ttlSeconds: number): Promise<void> {
		this.write(SoverixLevelKeys.guildOk(guildId), ok, ttlSeconds * 1000);
	}

	async clearGuildOk(guildId: string): Promise<void> {
		this.entries.delete(SoverixLevelKeys.guildOk(guildId));
	}

	async forgetUser(userId: string): Promise<void> {
		this.zset(SoverixLevelKeys.leaderboard).delete(userId);
		this.zset(SoverixLevelKeys.totals).delete(userId);
		this.entries.delete(SoverixLevelKeys.recent(userId));
		this.entries.delete(SoverixLevelKeys.cooldown(userId));
	}

	async lock(name: string, ttlMs: number): Promise<string | null> {
		if (this.read(SoverixLevelKeys.lock(name)) !== undefined) return null;
		const token = randomToken();
		this.write(SoverixLevelKeys.lock(name), token, ttlMs);
		return token;
	}

	async unlock(name: string, token: string): Promise<void> {
		if (this.read(SoverixLevelKeys.lock(name)) === token) this.entries.delete(SoverixLevelKeys.lock(name));
	}
}

let injected: SoverixLevelHotStore | null = null;
let shared: ValkeySoverixLevelHotStore | null = null;
let unavailableLogged = false;

/** Tests set a memory store here; null goes back to the real one. */
export function setSoverixLevelHotStore(store: SoverixLevelHotStore | null): void {
	injected = store;
}

/** False when the instance keeps its KV in Postgres or a Valkey cluster: LevelUP then stays off. */
export function isSoverixLevelHotStoreSupported(): boolean {
	return injected !== null || Boolean(process.env.VITEST) || Config.kv.mode === 'standalone';
}

let testStore: MemorySoverixLevelHotStore | null = null;

/** The store, or null when this instance cannot have one (see isSoverixLevelHotStoreSupported). */
export function getSoverixLevelHotStore(): SoverixLevelHotStore | null {
	if (injected) return injected;
	// The API tests run without Valkey: they share one memory store unless a test injects its own.
	if (process.env.VITEST) {
		testStore ??= new MemorySoverixLevelHotStore();
		return testStore;
	}
	if (!isSoverixLevelHotStoreSupported()) {
		if (!unavailableLogged) {
			Logger.warn({kvMode: Config.kv.mode}, 'Soverix LevelUP needs a standalone Valkey, it stays off');
			unavailableLogged = true;
		}
		return null;
	}
	shared ??= new ValkeySoverixLevelHotStore(
		new Redis(Config.kv.url, {maxRetriesPerRequest: 2, connectionName: 'soverix-levels', enableAutoPipelining: true}),
	);
	return shared;
}
