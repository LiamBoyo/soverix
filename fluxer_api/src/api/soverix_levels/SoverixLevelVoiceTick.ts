// SPDX-License-Identifier: AGPL-3.0-or-later

import {type ChannelID, createUserID, type GuildID} from '@app/api/BrandedTypes';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import type {ILiveKitService} from '@app/api/infrastructure/ILiveKitService';
import {REXCTL_TEST_ROOM_PREFIX} from '@app/api/infrastructure/LiveKitWebhookService';
import {parseRoomName} from '@app/api/infrastructure/VoiceRoomContext';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {getSoverixLevelHotStore, type SoverixLevelHotStore} from '@app/api/soverix_levels/SoverixLevelHotStore';
import {soverixLevelRepository as repo} from '@app/api/soverix_levels/SoverixLevelRepository';
import {
	dayExpiresAt,
	isEligibleUser,
	utcDay,
	type VoiceStateInput,
	voiceEarners,
} from '@app/api/soverix_levels/SoverixLevelRules';
import {
	creditSoverixXp,
	getSoverixLevelConfig,
	isSoverixGuildEligible,
	type SoverixLevelConfigState,
} from '@app/api/soverix_levels/SoverixLevelService';
import {countSoverixHomeActivity, type SoverixHomeGain} from '@app/api/soverix_server_home/SoverixServerHomeActivity';
import {mapWithConcurrency} from '@app/api/utils/ConcurrencyUtils';
import type {LoggerInterface} from '@fluxer/logger/src/LoggerInterface';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';

/*
 * Voice XP: once a minute (worker cron soverixLevelVoiceTick) every guild voice room of LiveKit is looked at, and
 * the gateway tells who is in the channel with their mute/deaf flags. An older gateway sends no flags: then nobody
 * earns (fail closed). The same minute never pays twice (hot store key per user and minute).
 */

const LOCK_NAME = 'voice-tick';
const LOCK_TTL_MS = 55_000;
const CHANNEL_CONCURRENCY = 4;

export interface SoverixVoiceTickDeps {
	liveKitService: Pick<ILiveKitService, 'listServers' | 'listRooms'>;
	gatewayService: Pick<IGatewayService, 'getVoiceStatesForChannel'>;
	logger: LoggerInterface;
	now: () => number;
}

interface VoiceChannel {
	guildId: GuildID;
	channelId: ChannelID;
}

async function listGuildVoiceChannels(deps: SoverixVoiceTickDeps): Promise<Array<VoiceChannel>> {
	const channels = new Map<string, VoiceChannel>();
	for (const server of deps.liveKitService.listServers()) {
		const result = await deps.liveKitService.listRooms(server);
		if (result.status === 'error') {
			deps.logger.warn({...server, errorCode: result.errorCode}, 'Soverix voice XP could not list rooms');
			continue;
		}
		for (const room of result.rooms) {
			if (room.numParticipants < 2 || room.name.startsWith(REXCTL_TEST_ROOM_PREFIX)) continue;
			const context = parseRoomName(room.name);
			if (context?.type !== 'guild') continue;
			// Stage shards share their channel.
			channels.set(context.channelId.toString(), {guildId: context.guildId, channelId: context.channelId});
		}
	}
	return [...channels.values()];
}

export interface SoverixVoiceTickResult {
	channels: number;
	credited: number;
}

export async function runSoverixVoiceTick(deps: SoverixVoiceTickDeps): Promise<SoverixVoiceTickResult> {
	const config = await getSoverixLevelConfig();
	const store = getSoverixLevelHotStore();
	if (config.mode === 'off' || !store) return {channels: 0, credited: 0};
	if (config.tuning.voice_xp_per_min <= 0) return {channels: 0, credited: 0};
	const token = await store.lock(LOCK_NAME, LOCK_TTL_MS);
	if (!token) return {channels: 0, credited: 0};
	try {
		const nowMs = deps.now();
		const channels = await listGuildVoiceChannels(deps);
		let credited = 0;
		await mapWithConcurrency(channels, CHANNEL_CONCURRENCY, async (channel) => {
			try {
				credited += await tickChannel(deps, store, config, channel, nowMs);
			} catch (error) {
				deps.logger.warn({error, channelId: channel.channelId.toString()}, 'Soverix voice XP skipped a channel');
			}
		});
		return {channels: channels.length, credited};
	} finally {
		await store.unlock(LOCK_NAME, token).catch(() => undefined);
	}
}

async function tickChannel(
	deps: SoverixVoiceTickDeps,
	store: SoverixLevelHotStore,
	config: SoverixLevelConfigState,
	channel: VoiceChannel,
	nowMs: number,
): Promise<number> {
	const {tuning} = config;
	const guild = await getGuildRepository().findUnique(channel.guildId);
	if (!guild || guild.afkChannelId === channel.channelId) return 0;
	if (!(await isSoverixGuildEligible(store, channel.guildId, tuning, nowMs))) return 0;
	const {voiceStates} = await deps.gatewayService.getVoiceStatesForChannel({
		guildId: channel.guildId,
		channelId: channel.channelId,
	});
	const states: Array<VoiceStateInput> = voiceStates.map((state) => ({
		userId: state.userId,
		mute: state.mute,
		deaf: state.deaf,
		selfMute: state.selfMute,
		selfDeaf: state.selfDeaf,
		stageRole: state.stageRole,
	}));
	const userIds = [...new Set(states.map((state) => state.userId))];
	if (userIds.length < 2) return 0;
	const users = await getUserRepository().listUsers(userIds.map((id) => createUserID(BigInt(id))));
	const eligible = new Set<string>();
	for (const user of users) {
		if (user.isSystem || !isEligibleUser(user, tuning, nowMs)) continue;
		if ((await repo.getLevel(user.id))?.excluded) continue;
		eligible.add(user.id.toString());
	}
	const minute = Math.floor(nowMs / 60_000);
	const gains: Array<SoverixHomeGain> = [];
	for (const userId of voiceEarners(states, (id) => eligible.has(id))) {
		const gate = await store.gateVoice({
			userId,
			minute,
			day: utcDay(nowMs),
			dayExpiresAt: dayExpiresAt(nowMs),
			xp: tuning.voice_xp_per_min,
			dailyCap: tuning.voice_daily_cap,
		});
		if (gate.granted <= 0) continue;
		const credited = await creditSoverixXp(store, config, {
			userId: createUserID(BigInt(userId)),
			xp: gate.granted,
			source: 'voice',
			capHit: gate.dayTotal >= tuning.voice_daily_cap,
			nowMs,
		});
		if (credited) gains.push({userId, xp: gate.granted});
	}
	await countSoverixHomeActivity(channel.guildId, channel.channelId, gains, nowMs);
	return gains.length;
}

export const soverixLevelVoiceTickTask: WorkerTaskHandler = async (_payload, helpers) => {
	const {getWorkerDependencies} = await import('@app/api/worker/WorkerContext');
	const {liveKitService, gatewayService} = getWorkerDependencies();
	const result = await runSoverixVoiceTick({liveKitService, gatewayService, logger: helpers.logger, now: Date.now});
	if (result.credited > 0) helpers.logger.debug(result, 'Soverix voice XP tick');
};
