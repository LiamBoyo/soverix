// SPDX-License-Identifier: AGPL-3.0-or-later

import {createUserID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import type {GatewayDispatchEvent} from '@app/api/constants/Gateway';
import {Logger} from '@app/api/Logger';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {
	levelNotPublicError,
	levelsDisabledError,
	levelsInvalidTuningError,
	levelsStoreUnavailableError,
} from '@app/api/soverix_levels/SoverixLevelErrors';
import {
	getSoverixLevelHotStore,
	isSoverixLevelHotStoreSupported,
	type SoverixLevelHotStore,
} from '@app/api/soverix_levels/SoverixLevelHotStore';
import {soverixLevelRepository as repo} from '@app/api/soverix_levels/SoverixLevelRepository';
import {
	isOldEnough,
	lastUtcDays,
	lastUtcHours,
	leaderboardScore,
	utcDay,
	utcHour,
	xpOfScore,
} from '@app/api/soverix_levels/SoverixLevelRules';
import type {SoverixLevelDailyRow, SoverixLevelRow} from '@app/api/soverix_levels/SoverixLevelTables';
import {mapUserToPartialResponse} from '@app/api/user/UserMappers';
import {
	findInvalidSoverixLevelTuning,
	isSoverixLevelMode,
	SOVERIX_LEVEL_DEFAULT_TUNING,
	SOVERIX_LEVEL_LEADERBOARD_PAGE_SIZE,
	SOVERIX_LEVEL_LEADERBOARD_SIZE,
	SOVERIX_LEVEL_TUNING_KEYS,
	SOVERIX_LEVEL_UP_EVENT,
	type SoverixLevelMode,
	type SoverixLevelTuning,
	soverixLevelProgress,
} from '@fluxer/constants/src/SoverixLevelConstants';
import type {
	SoverixLeaderboardResponse,
	SoverixLevelAdminStats,
	SoverixLevelProgressResponse,
	SoverixLevelSettingsUpdateRequest,
	SoverixLevelUpEvent,
	SoverixOwnLevelResponse,
	SoverixRankCardResponse,
} from '@fluxer/schema/src/domains/user/SoverixLevelSchemas';

/*
 * LevelUP core: instance config, crediting XP, the leaderboard and the user/staff operations.
 * The KV rows (SoverixLevelTables) are the truth; the hot store holds the counters and the leaderboard.
 */

export interface SoverixLevelConfigState {
	mode: SoverixLevelMode;
	tuning: SoverixLevelTuning;
}

const MODE_KEY = 'mode';
const TUNING_KEY = 'tuning';
const CONFIG_CACHE_MS = 30_000;
let configCache: {state: SoverixLevelConfigState; expiresAt: number} | null = null;

export function clearSoverixLevelConfigCache(): void {
	configCache = null;
}

function parseTuning(text: string | null): SoverixLevelTuning {
	if (!text) return {...SOVERIX_LEVEL_DEFAULT_TUNING};
	try {
		const stored = JSON.parse(text) as Partial<Record<keyof SoverixLevelTuning, unknown>>;
		const tuning = {...SOVERIX_LEVEL_DEFAULT_TUNING};
		for (const key of SOVERIX_LEVEL_TUNING_KEYS) {
			if (typeof stored[key] === 'number') tuning[key] = stored[key];
		}
		return findInvalidSoverixLevelTuning(tuning) === null ? tuning : {...SOVERIX_LEVEL_DEFAULT_TUNING};
	} catch {
		return {...SOVERIX_LEVEL_DEFAULT_TUNING};
	}
}

/** The stored config. Without a usable hot store the mode is always off. */
export async function getSoverixLevelConfig(): Promise<SoverixLevelConfigState> {
	const now = Date.now();
	if (configCache && configCache.expiresAt > now) return configCache.state;
	const [mode, tuning] = await Promise.all([repo.getConfig(MODE_KEY), repo.getConfig(TUNING_KEY)]);
	const state: SoverixLevelConfigState = {
		mode: isSoverixLevelHotStoreSupported() && isSoverixLevelMode(mode) ? mode : 'off',
		tuning: parseTuning(tuning),
	};
	configCache = {state, expiresAt: now + CONFIG_CACHE_MS};
	return state;
}

export async function setSoverixLevelMode(mode: SoverixLevelMode): Promise<void> {
	if (mode !== 'off' && !isSoverixLevelHotStoreSupported()) throw levelsStoreUnavailableError();
	await repo.setConfig(MODE_KEY, mode);
	clearSoverixLevelConfigCache();
}

export async function setSoverixLevelTuning(tuning: SoverixLevelTuning): Promise<void> {
	const invalid = findInvalidSoverixLevelTuning(tuning);
	if (invalid !== null) throw levelsInvalidTuningError(invalid);
	const clean = Object.fromEntries(SOVERIX_LEVEL_TUNING_KEYS.map((key) => [key, tuning[key]]));
	await repo.setConfig(TUNING_KEY, JSON.stringify(clean));
	clearSoverixLevelConfigCache();
}

/** Users see LevelUP only in the "on" mode. In "shadow" it counts, but every user endpoint says it is off. */
export async function assertSoverixLevelsLive(): Promise<SoverixLevelConfigState & {store: SoverixLevelHotStore}> {
	const config = await getSoverixLevelConfig();
	const store = getSoverixLevelHotStore();
	if (config.mode !== 'on' || !store) throw levelsDisabledError();
	return {...config, store};
}

export function emptySoverixLevelRow(userId: UserID, now = new Date()): SoverixLevelRow {
	return {
		user_id: userId,
		total_xp: 0,
		level: 0,
		total_reached_at: now,
		show_on_profile: true,
		show_on_leaderboard: true,
		levelup_notify: true,
		excluded: false,
		excluded_reason: null,
		bar_color: null,
		card_style: null,
		updated_at: now,
	};
}

function isListed(row: SoverixLevelRow): boolean {
	return row.show_on_leaderboard && !row.excluded && row.total_xp > 0;
}

/** Puts the hot store in line with one row: totals, and the leaderboard when the user is listed. */
async function syncHot(store: SoverixLevelHotStore, row: SoverixLevelRow): Promise<void> {
	const userId = row.user_id.toString();
	await store.setTotal(userId, row.total_xp);
	if (isListed(row)) await store.setLeaderboardScore(userId, leaderboardScore(row.total_xp, row.total_reached_at));
	else await store.removeFromLeaderboard(userId);
}

const LOCK_TTL_MS = 5000;
const LOCK_WAIT_MS = 3000;

/** Serializes read-modify-write of one user's row over every process. */
async function withUserLock<T>(store: SoverixLevelHotStore, userId: UserID, work: () => Promise<T>): Promise<T> {
	const name = `user:${userId}`;
	const deadline = Date.now() + LOCK_WAIT_MS;
	let token = await store.lock(name, LOCK_TTL_MS);
	while (token === null) {
		if (Date.now() > deadline) throw new Error(`Soverix level lock busy for ${userId}`);
		await new Promise((resolve) => setTimeout(resolve, 25 + Math.random() * 50));
		token = await store.lock(name, LOCK_TTL_MS);
	}
	try {
		return await work();
	} finally {
		await store.unlock(name, token).catch(() => undefined);
	}
}

function progressOf(totalXp: number, tuning: SoverixLevelTuning): SoverixLevelProgressResponse {
	return {total_xp: totalXp, ...soverixLevelProgress(totalXp, tuning)};
}

export interface CreditInput {
	userId: UserID;
	xp: number;
	source: 'msg' | 'voice';
	/** The daily counter reached its cap with this credit. */
	capHit: boolean;
	nowMs: number;
}

/** Adds XP that the hot store has granted. Sends the level-up event in the "on" mode. */
export async function creditSoverixXp(
	store: SoverixLevelHotStore,
	config: SoverixLevelConfigState,
	input: CreditInput,
): Promise<SoverixLevelRow | null> {
	if (input.xp <= 0) return null;
	const now = new Date(input.nowMs);
	const day = utcDay(input.nowMs);
	const result = await withUserLock(store, input.userId, async () => {
		const row = (await repo.getLevel(input.userId)) ?? emptySoverixLevelRow(input.userId, now);
		if (row.excluded) return null;
		const previousLevel = soverixLevelProgress(row.total_xp, config.tuning).level;
		const total = row.total_xp + input.xp;
		const updated: SoverixLevelRow = {
			...row,
			total_xp: total,
			level: soverixLevelProgress(total, config.tuning).level,
			total_reached_at: now,
			updated_at: now,
		};
		await repo.upsertLevel(updated);
		const daily: SoverixLevelDailyRow = (await repo.getDaily(input.userId, day)) ?? {
			user_id: input.userId,
			day,
			msg_xp: 0,
			voice_xp: 0,
			msg_cap_hit: false,
			voice_cap_hit: false,
		};
		if (input.source === 'msg') {
			daily.msg_xp += input.xp;
			daily.msg_cap_hit ||= input.capHit;
		} else {
			daily.voice_xp += input.xp;
			daily.voice_cap_hit ||= input.capHit;
		}
		await repo.upsertDaily(daily);
		return {updated, previousLevel};
	});
	if (!result) return null;
	const {updated, previousLevel} = result;
	const userId = input.userId.toString();
	await syncHot(store, updated);
	await store.addGain(utcHour(input.nowMs), userId, input.xp);
	if (input.capHit) await store.markCapHit(day, input.source, userId);
	if (config.mode === 'on' && updated.levelup_notify && updated.level > previousLevel) {
		await notifyLevelUp(updated, previousLevel, config.tuning);
	}
	return updated;
}

async function notifyLevelUp(row: SoverixLevelRow, previousLevel: number, tuning: SoverixLevelTuning) {
	try {
		const {getGatewayService} = await import('@app/api/middleware/ServiceRegistry');
		const data: SoverixLevelUpEvent = {...progressOf(row.total_xp, tuning), previous_level: previousLevel};
		await getGatewayService().dispatchPresence({
			userId: row.user_id,
			event: SOVERIX_LEVEL_UP_EVENT as GatewayDispatchEvent,
			data,
		});
	} catch (error) {
		Logger.warn({error, userId: row.user_id.toString()}, 'Could not send the Soverix level-up event');
	}
}

// Guild eligibility

const GUILD_OK_TTL_SECONDS = 3600;
const MEMBER_PAGE = 100;

function guildOkKey(guildId: GuildID, tuning: SoverixLevelTuning): string {
	return `${guildId}:${tuning.min_guild_humans}:${tuning.min_guild_age_days}`;
}

/**
 * Members who are not bots, counted exactly until `cap` is reached. The stored count is dropped when a member
 * joins or leaves (onSoverixLevelGuildMembersChanged), so it is recounted on the next message or voice minute.
 */
export async function countSoverixGuildHumans(guildId: GuildID, cap: number): Promise<number> {
	const stored = await repo.getGuildHumans(guildId);
	if (stored && (stored.cap >= cap || stored.humans < stored.cap)) return Math.min(stored.humans, cap);
	const guilds = getGuildRepository();
	const users = getUserRepository();
	let humans = 0;
	let after: UserID | undefined;
	while (humans < cap) {
		const members = await guilds.listMembersPaginated(guildId, MEMBER_PAGE, after);
		if (members.length === 0) break;
		const found = await users.listUsers(members.map((member) => member.userId));
		humans += found.filter((user) => !user.isBot && !user.isSystem).length;
		if (members.length < MEMBER_PAGE) break;
		after = members[members.length - 1]!.userId;
	}
	humans = Math.min(humans, cap);
	await repo.setGuildHumans({guild_id: guildId, humans, cap, counted_at: new Date()});
	return humans;
}

export async function isSoverixGuildEligible(
	store: SoverixLevelHotStore,
	guildId: GuildID,
	tuning: SoverixLevelTuning,
	nowMs: number,
): Promise<boolean> {
	const key = guildOkKey(guildId, tuning);
	const cached = await store.getGuildOk(key);
	if (cached !== null) return cached;
	let ok = isOldEnough(guildId, tuning.min_guild_age_days, nowMs);
	if (ok) ok = (await countSoverixGuildHumans(guildId, tuning.min_guild_humans)) >= tuning.min_guild_humans;
	await store.setGuildOk(key, ok, GUILD_OK_TTL_SECONDS);
	return ok;
}

/** A member joined or left (SoverixLevelHooks): the count is made again when next needed. */
export async function resetSoverixGuildHumans(guildId: GuildID): Promise<void> {
	await repo.deleteGuildHumans(guildId);
	const store = getSoverixLevelHotStore();
	if (store) await store.clearGuildOk(guildOkKey(guildId, (await getSoverixLevelConfig()).tuning));
}

// User endpoints

async function getRowOrEmpty(userId: UserID): Promise<SoverixLevelRow> {
	return (await repo.getLevel(userId)) ?? emptySoverixLevelRow(userId);
}

async function rankOf(store: SoverixLevelHotStore, row: SoverixLevelRow): Promise<number | null> {
	if (!isListed(row)) return null;
	const index = await store.leaderboardRank(row.user_id.toString());
	return index === null ? null : index + 1;
}

/** Where a hidden user would be among the listed users. */
async function wouldBeRankOf(store: SoverixLevelHotStore, row: SoverixLevelRow): Promise<number | null> {
	if (row.excluded || row.total_xp <= 0) return null;
	return (await store.countAbove(leaderboardScore(row.total_xp, row.total_reached_at))) + 1;
}

export async function getOwnSoverixLevel(userId: UserID): Promise<SoverixOwnLevelResponse> {
	const {store, tuning} = await assertSoverixLevelsLive();
	const row = await getRowOrEmpty(userId);
	const listed = row.show_on_leaderboard && !row.excluded;
	return {
		...progressOf(row.total_xp, tuning),
		settings: {
			show_on_profile: row.show_on_profile,
			show_on_leaderboard: row.show_on_leaderboard,
			levelup_notify: row.levelup_notify,
		},
		rank: await rankOf(store, row),
		would_be_rank: listed ? null : await wouldBeRankOf(store, row),
		excluded: row.excluded,
	};
}

export async function updateOwnSoverixLevelSettings(
	userId: UserID,
	request: SoverixLevelSettingsUpdateRequest,
): Promise<SoverixOwnLevelResponse> {
	const {store} = await assertSoverixLevelsLive();
	await withUserLock(store, userId, async () => {
		const row = await getRowOrEmpty(userId);
		const updated: SoverixLevelRow = {
			...row,
			show_on_profile: request.show_on_profile ?? row.show_on_profile,
			show_on_leaderboard: request.show_on_leaderboard ?? row.show_on_leaderboard,
			levelup_notify: request.levelup_notify ?? row.levelup_notify,
			updated_at: new Date(),
		};
		await repo.upsertLevel(updated);
		await syncHot(store, updated);
	});
	return await getOwnSoverixLevel(userId);
}

/** The level on someone's profile: only when they show it there. */
export async function getSoverixProfileLevel(targetId: UserID): Promise<SoverixLevelProgressResponse> {
	const {tuning} = await assertSoverixLevelsLive();
	const user = await getUserRepository().findUnique(targetId);
	if (!user || user.isBot || user.isSystem) throw levelNotPublicError();
	const row = await getRowOrEmpty(targetId);
	if (!row.show_on_profile || row.excluded) throw levelNotPublicError();
	return progressOf(row.total_xp, tuning);
}

/**
 * A rank card. The own card always works (a hidden user sees where they would be). Anyone else's only when they
 * are on the leaderboard; otherwise one answer for every case (hidden, excluded, unknown).
 */
export async function getSoverixRankCard(viewerId: UserID, targetId: UserID): Promise<SoverixRankCardResponse> {
	const {store, tuning} = await assertSoverixLevelsLive();
	const user = await getUserRepository().findUnique(targetId);
	if (!user || user.isBot || user.isSystem) throw levelNotPublicError();
	const row = await getRowOrEmpty(targetId);
	const own = viewerId === targetId;
	const visible = row.show_on_leaderboard && !row.excluded;
	if (!own && !visible) throw levelNotPublicError();
	const card: SoverixRankCardResponse = {
		...progressOf(row.total_xp, tuning),
		user: mapUserToPartialResponse(user),
		rank: visible ? await rankOf(store, row) : await wouldBeRankOf(store, row),
	};
	if (own && !visible) card.hidden = true;
	return card;
}

export async function getSoverixLeaderboard(page: number): Promise<SoverixLeaderboardResponse> {
	const {store, tuning} = await assertSoverixLevelsLive();
	const size = Math.min(await store.leaderboardSize(), SOVERIX_LEVEL_LEADERBOARD_SIZE);
	const pageCount = Math.max(1, Math.ceil(size / SOVERIX_LEVEL_LEADERBOARD_PAGE_SIZE));
	const current = Math.min(Math.max(1, page), pageCount);
	const start = (current - 1) * SOVERIX_LEVEL_LEADERBOARD_PAGE_SIZE;
	const stop = Math.min(start + SOVERIX_LEVEL_LEADERBOARD_PAGE_SIZE, size) - 1;
	const slice = stop >= start ? await store.leaderboardRange(start, stop) : [];
	const users = await getUserRepository().listUsers(slice.map((entry) => createUserID(BigInt(entry.userId))));
	const byId = new Map(users.map((user) => [user.id.toString(), user]));
	const entries = slice.flatMap((entry, index) => {
		const user = byId.get(entry.userId);
		if (!user) return [];
		const totalXp = xpOfScore(entry.score);
		return [
			{
				rank: start + index + 1,
				user: mapUserToPartialResponse(user),
				level: soverixLevelProgress(totalXp, tuning).level,
				total_xp: totalXp,
			},
		];
	});
	return {entries, page: current, page_count: pageCount, page_size: SOVERIX_LEVEL_LEADERBOARD_PAGE_SIZE};
}

// Staff

let adjustmentSequence = 0;

/** Sorts by time; within one millisecond of one process by order. */
function adjustmentId(nowMs: number): string {
	adjustmentSequence = (adjustmentSequence + 1) % 1_000_000;
	const sequence = adjustmentSequence.toString().padStart(6, '0');
	return `${nowMs.toString().padStart(15, '0')}-${sequence}-${Math.random().toString(36).slice(2, 8)}`;
}

function requireStore(): SoverixLevelHotStore {
	const store = getSoverixLevelHotStore();
	if (!store) throw levelsStoreUnavailableError();
	return store;
}

export interface SoverixLevelAdjustResult {
	total_before: number;
	total_after: number;
	level: number;
}

/** Adds or takes XP, or sets it to zero, with a reason. The total never goes below zero. */
export async function adjustSoverixXp(params: {
	actorId: UserID;
	userId: UserID;
	delta?: number;
	reset?: boolean;
	reason: string;
}): Promise<SoverixLevelAdjustResult> {
	const store = requireStore();
	const {tuning} = await getSoverixLevelConfig();
	const nowMs = Date.now();
	const now = new Date(nowMs);
	const updated = await withUserLock(store, params.userId, async () => {
		const row = await getRowOrEmpty(params.userId);
		const total = params.reset ? 0 : Math.max(0, row.total_xp + (params.delta ?? 0));
		const next: SoverixLevelRow = {
			...row,
			total_xp: total,
			level: soverixLevelProgress(total, tuning).level,
			total_reached_at: now,
			updated_at: now,
		};
		await repo.upsertLevel(next);
		await repo.addAdjustment({
			user_id: params.userId,
			adjustment_id: adjustmentId(nowMs),
			actor_id: params.actorId,
			kind: params.reset ? 'reset' : 'delta',
			delta: total - row.total_xp,
			total_before: row.total_xp,
			total_after: total,
			reason: params.reason,
			at: now,
		});
		return {next, before: row.total_xp};
	});
	await syncHot(store, updated.next);
	return {total_before: updated.before, total_after: updated.next.total_xp, level: updated.next.level};
}

/** Takes a user out of LevelUP (no XP, not listed) or back in. Their XP stays. */
export async function setSoverixLevelExclusion(params: {
	actorId: UserID;
	userId: UserID;
	excluded: boolean;
	reason: string;
}): Promise<void> {
	const store = requireStore();
	const nowMs = Date.now();
	const row = await withUserLock(store, params.userId, async () => {
		const current = await getRowOrEmpty(params.userId);
		const next: SoverixLevelRow = {
			...current,
			excluded: params.excluded,
			excluded_reason: params.excluded ? params.reason : null,
			updated_at: new Date(nowMs),
		};
		await repo.upsertLevel(next);
		await repo.addAdjustment({
			user_id: params.userId,
			adjustment_id: adjustmentId(nowMs),
			actor_id: params.actorId,
			kind: params.excluded ? 'exclude' : 'include',
			delta: 0,
			total_before: current.total_xp,
			total_after: current.total_xp,
			reason: params.reason,
			at: new Date(nowMs),
		});
		return next;
	});
	await syncHot(store, row);
}

export async function getSoverixLevelAdminUser(userId: UserID) {
	const {tuning} = await getSoverixLevelConfig();
	const store = getSoverixLevelHotStore();
	const row = await getRowOrEmpty(userId);
	const [daily, adjustments] = await Promise.all([repo.listDaily(userId), repo.listAdjustments(userId)]);
	return {
		user_id: userId.toString(),
		...progressOf(row.total_xp, tuning),
		rank: store ? await rankOf(store, row) : null,
		settings: {
			show_on_profile: row.show_on_profile,
			show_on_leaderboard: row.show_on_leaderboard,
			levelup_notify: row.levelup_notify,
		},
		excluded: row.excluded,
		excluded_reason: row.excluded_reason,
		// Without user_id: it is a bigint, which JSON cannot carry.
		daily: daily.map((entry) => ({
			day: entry.day,
			msg_xp: entry.msg_xp,
			voice_xp: entry.voice_xp,
			msg_cap_hit: entry.msg_cap_hit,
			voice_cap_hit: entry.voice_cap_hit,
		})),
		adjustments: adjustments.map((entry) => ({
			...entry,
			user_id: entry.user_id.toString(),
			actor_id: entry.actor_id.toString(),
			at: entry.at.toISOString(),
		})),
	};
}

async function withUsernames<T extends {userId: string}>(entries: Array<T>) {
	const users = await getUserRepository().listUsers(entries.map((entry) => createUserID(BigInt(entry.userId))));
	const byId = new Map(users.map((user) => [user.id.toString(), user]));
	return entries.map(({userId, ...rest}) => {
		const user = byId.get(userId);
		return {
			user_id: userId,
			username: user ? `${user.username}#${user.discriminator.toString().padStart(4, '0')}` : null,
			...rest,
		};
	});
}

const ANOMALY_LIMIT = 50;

export async function getSoverixLevelAnomalies() {
	const store = requireStore();
	const nowMs = Date.now();
	const [top24h, caps7d, caps30d] = await Promise.all([
		store.topGains(lastUtcHours(nowMs, 24), ANOMALY_LIMIT),
		store.topCapHits(lastUtcDays(nowMs, 7), ANOMALY_LIMIT),
		store.topCapHits(lastUtcDays(nowMs, 30), ANOMALY_LIMIT),
	]);
	return {
		top_xp_24h: await withUsernames(top24h),
		cap_days_7d: await withUsernames(caps7d),
		cap_days_30d: await withUsernames(caps30d),
	};
}

const STATS_SAMPLE = 100_000;
const HISTOGRAM_BUCKET = 5;

function percentile(sortedAsc: Array<number>, p: number): number {
	if (sortedAsc.length === 0) return 0;
	return sortedAsc[Math.min(sortedAsc.length - 1, Math.floor((p / 100) * sortedAsc.length))]!;
}

export async function getSoverixLevelStats(): Promise<SoverixLevelAdminStats | null> {
	const store = getSoverixLevelHotStore();
	if (!store) return null;
	const {tuning} = await getSoverixLevelConfig();
	const nowMs = Date.now();
	const [totals, gains, msgCaps, voiceCaps] = await Promise.all([
		store.listTotals(STATS_SAMPLE),
		store.topGains(lastUtcHours(nowMs, 24), STATS_SAMPLE),
		store.countCapHits(utcDay(nowMs), 'msg'),
		store.countCapHits(utcDay(nowMs), 'voice'),
	]);
	const buckets = new Map<number, number>();
	for (const {total} of totals) {
		const bucket = Math.floor(soverixLevelProgress(total, tuning).level / HISTOGRAM_BUCKET) * HISTOGRAM_BUCKET;
		buckets.set(bucket, (buckets.get(bucket) ?? 0) + 1);
	}
	const daily = gains.map((entry) => entry.xp).sort((a, b) => a - b);
	return {
		users_with_xp: await store.countTotals(),
		level_histogram: [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([level, users]) => ({level, users})),
		active_24h: daily.length,
		xp_24h_p50: percentile(daily, 50),
		xp_24h_p90: percentile(daily, 90),
		xp_24h_p99: percentile(daily, 99),
		msg_cap_hits_24h: msgCaps,
		voice_cap_hits_24h: voiceCaps,
	};
}

/** Refills the leaderboard and the totals from the KV rows. Rare: it reads the whole table. */
export async function rebuildSoverixLeaderboard(): Promise<{users: number; listed: number}> {
	const store = requireStore();
	const token = await store.lock('rebuild', 10 * 60 * 1000);
	if (!token) return {users: -1, listed: -1};
	try {
		const rows = await repo.listLevels();
		await store.clearLeaderboard();
		let listed = 0;
		for (const row of rows) {
			await syncHot(store, row);
			if (isListed(row)) listed += 1;
		}
		return {users: rows.length, listed};
	} finally {
		await store.unlock('rebuild', token);
	}
}

// Account deletion and data export

/** Account deletion (GDPR): rows and hot keys of the user. */
export async function deleteSoverixLevelData(userId: UserID): Promise<void> {
	await repo.deleteUser(userId);
	await getSoverixLevelHotStore()?.forgetUser(userId.toString());
}

/** For the data export: everything LevelUP keeps about the user, or null when there is nothing. */
export async function exportSoverixLevelData(userId: UserID) {
	const [row, daily, adjustments] = await Promise.all([
		repo.getLevel(userId),
		repo.listDaily(userId),
		repo.listAdjustments(userId),
	]);
	if (!row && daily.length === 0 && adjustments.length === 0) return null;
	return {
		total_xp: row?.total_xp ?? 0,
		level: row?.level ?? 0,
		total_reached_at: row?.total_reached_at.toISOString() ?? null,
		settings: row
			? {
					show_on_profile: row.show_on_profile,
					show_on_leaderboard: row.show_on_leaderboard,
					levelup_notify: row.levelup_notify,
				}
			: null,
		excluded: row?.excluded ?? false,
		excluded_reason: row?.excluded_reason ?? null,
		daily: daily.map(({user_id: _userId, ...rest}) => rest),
		adjustments: adjustments.map((entry) => ({
			kind: entry.kind,
			delta: entry.delta,
			total_before: entry.total_before,
			total_after: entry.total_after,
			reason: entry.reason,
			at: entry.at.toISOString(),
		})),
	};
}
