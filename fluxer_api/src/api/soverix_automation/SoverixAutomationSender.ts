// SPDX-License-Identifier: AGPL-3.0-or-later

import {randomUUID} from 'node:crypto';
import {type ChannelID, createMessageID, type GuildID, type MessageID, type UserID} from '@app/api/BrandedTypes';
import type {ChannelService} from '@app/api/channel/services/ChannelService';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import {contentModerationService} from '@app/api/infrastructure/ContentModerationService';
import {getKVClient, getSnowflakeService} from '@app/api/middleware/ServiceRegistry';
import {getGuildAuditLogService, getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import type {Channel} from '@app/api/models/Channel';
import type {Guild} from '@app/api/models/Guild';
import type {User} from '@app/api/models/User';
import {findSoverixAutomationChannel} from '@app/api/soverix_automation/SoverixAutomationChannels';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {resolveSoverixSenderId} from '@app/api/soverix_automation/SoverixAutomationSenderAccount';
import type {
	SoverixAutomationGuildRow,
	SoverixAutomationQueueGuildRow,
	SoverixAutomationQueueRow,
} from '@app/api/soverix_automation/SoverixAutomationTables';
import {mapWithConcurrency} from '@app/api/utils/ConcurrencyUtils';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {MessageTypes} from '@fluxer/constants/src/ChannelConstants';
import {GuildFeatures} from '@fluxer/constants/src/GuildConstants';
import {
	escapeSoverixAutomationName,
	renderSoverixAutomationText,
	SOVERIX_AUTOMATION_QUEUE_AUDIT_KEY,
	SOVERIX_AUTOMATION_QUEUE_WARNING,
	type SoverixAutomationModule,
} from '@fluxer/constants/src/SoverixAutomationConstants';
import {UserFlags} from '@fluxer/constants/src/UserConstants';
import type {LoggerInterface} from '@fluxer/logger/src/LoggerInterface';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';

/*
 * The worker cron soverixAutomationTick runs every three seconds while any community has a queue, and sends at
 * most one message per community. An entry is taken out before the message is sent: after a crash one message may
 * be missing, but nobody is welcomed twice.
 */

const GUILD_CONCURRENCY = 4;
const LOCK_TTL_SECONDS = 60;
/** A little under the cron period, so late ticks cannot send in a burst and early ones do not skip a turn. */
const PACE_TTL_SECONDS = 2;
const GONE_FLAGS = UserFlags.DELETED | UserFlags.SELF_DELETED;

export interface SoverixAutomationSenderDeps {
	channelService: ChannelService;
	logger: LoggerInterface;
}

interface RenderedMessage {
	content: string;
	mentionUserIds: Array<UserID>;
}

interface ReadyMessage extends RenderedMessage {
	channel: Channel;
	/** Only for a message that may be tried again. */
	messageId?: MessageID;
}

/** Fills in the text for this user. Throws when the result is blocked by the phrase bans. */
export function renderSoverixAutomationMessage(
	guild: Guild,
	user: User,
	module: SoverixAutomationModule,
	channelId: ChannelID,
	template: string,
): RenderedMessage {
	const name = escapeSoverixAutomationName(user.globalName ?? user.username);
	// Someone who left cannot be mentioned, so a goodbye shows the plain name.
	const mentions = module === 'welcome' && template.includes('{user}');
	const content = renderSoverixAutomationText(template, {
		user: mentions ? `<@${user.id}>` : name,
		username: name,
		server: escapeSoverixAutomationName(guild.name),
		membercount: String(guild.memberCount),
	});
	contentModerationService.scanText(content, {
		userId: user.id,
		guildId: guild.id,
		channelId,
		messageId: null,
		surface: 'message_content',
	});
	return {content, mentionUserIds: mentions ? [user.id] : []};
}

export async function sendSoverixAutomationMessage(channelService: ChannelService, message: ReadyMessage) {
	return await channelService.messages.send.sendSystemMessage({
		channel: message.channel,
		messageId: message.messageId ?? createMessageID(await getSnowflakeService().generateForChannel(message.channel.id)),
		authorId: await resolveSoverixSenderId(),
		type: MessageTypes.DEFAULT,
		content: message.content,
		mentionUserIds: message.mentionUserIds,
	});
}

const lockKey = (guildId: GuildID) => `svx:auto:lock:${guildId}`;
const paceKey = (guildId: GuildID) => `svx:auto:pace:${guildId}`;

/** The user this entry is still true for, or null when the message must not be sent. */
async function resolveUser(entry: SoverixAutomationQueueRow): Promise<User | null> {
	const guilds = getGuildRepository();
	const member = await guilds.getMember(entry.guild_id, entry.user_id);
	if (entry.kind === 'welcome') {
		// Left, kicked, banned, or came back since: then the new membership has its own entry.
		if (member?.joinedAt.getTime() !== entry.joined_at.getTime()) return null;
	} else if (member || (await guilds.getBan(entry.guild_id, entry.user_id))) {
		return null;
	}
	const user = await getUserRepository().findUnique(entry.user_id);
	return user && (user.flags & GONE_FLAGS) === 0n ? user : null;
}

async function prepareMessage(
	guild: Guild,
	settings: SoverixAutomationGuildRow,
	entry: SoverixAutomationQueueRow,
	findChannel: (id: ChannelID) => Promise<Channel | null>,
): Promise<ReadyMessage | null> {
	const module: SoverixAutomationModule = entry.kind === 'welcome' ? 'welcome' : 'goodbye';
	const channelId = settings[`${module}_channel_id`];
	const template = settings[`${module}_text`];
	if (!settings[`${module}_enabled`] || !channelId || !template) return null;
	const channel = await findChannel(channelId);
	if (!channel) return null;
	const user = await resolveUser(entry);
	if (!user) return null;
	try {
		return {channel, ...renderSoverixAutomationMessage(guild, user, module, channelId, template)};
	} catch {
		return null;
	}
}

async function warnLongQueue(guildId: GuildID, logger: LoggerInterface): Promise<void> {
	await automation.markQueueWarned(guildId, new Date());
	logger.warn({guildId: guildId.toString()}, 'The welcome queue of a community is long');
	await getGuildAuditLogService().record({
		guildId,
		userId: SYSTEM_USER_ID,
		action: AuditLogActionType.GUILD_UPDATE,
		targetId: guildId,
		changes: [{key: SOVERIX_AUTOMATION_QUEUE_AUDIT_KEY, new_value: SOVERIX_AUTOMATION_QUEUE_WARNING}],
	});
}

async function sendNext(deps: SoverixAutomationSenderDeps, queue: SoverixAutomationQueueGuildRow): Promise<boolean> {
	const guildId = queue.guild_id;
	const [guild, settings] = await Promise.all([getGuildRepository().findUnique(guildId), automation.getGuild(guildId)]);
	if (!guild || !settings) {
		await automation.clearQueue(guildId);
		return false;
	}
	const entries = await automation.listQueue(guildId, SOVERIX_AUTOMATION_QUEUE_WARNING + 1);
	if (entries.length > SOVERIX_AUTOMATION_QUEUE_WARNING && !queue.warned_at) await warnLongQueue(guildId, deps.logger);
	if (guild.features.has(GuildFeatures.RAID_DETECTED)) return false;
	const channels = new Map<ChannelID, Promise<Channel | null>>();
	const findChannel = (id: ChannelID) => {
		const known = channels.get(id) ?? findSoverixAutomationChannel(guildId, id);
		channels.set(id, known);
		return known;
	};
	for (const entry of entries) {
		const message = await prepareMessage(guild, settings, entry, findChannel);
		if (message && !(await getKVClient().setnx(paceKey(guildId), '1', PACE_TTL_SECONDS))) return false;
		await automation.removeFromQueue(entry);
		if (!message) continue;
		await sendSoverixAutomationMessage(deps.channelService, message);
		return true;
	}
	if (entries.length <= SOVERIX_AUTOMATION_QUEUE_WARNING) await automation.deactivateQueue(guildId);
	return false;
}

/** Returns how many messages were sent. */
export async function runSoverixAutomationTick(deps: SoverixAutomationSenderDeps): Promise<number> {
	const queues = await automation.listQueueGuilds();
	if (queues.length === 0) return 0;
	if (!(await automation.isEnabled())) {
		for (const queue of queues) await automation.clearQueue(queue.guild_id);
		return 0;
	}
	const kv = getKVClient();
	let sent = 0;
	await mapWithConcurrency(queues, GUILD_CONCURRENCY, async (queue) => {
		const token = randomUUID();
		const key = lockKey(queue.guild_id);
		try {
			if (!(await kv.acquireLock(key, token, LOCK_TTL_SECONDS))) return;
			try {
				if (await sendNext(deps, queue)) sent += 1;
			} finally {
				await kv.releaseLock(key, token);
			}
		} catch (error) {
			deps.logger.warn({error, guildId: queue.guild_id.toString()}, 'Soverix automation could not send a message');
		}
	});
	return sent;
}

export const soverixAutomationTickTask: WorkerTaskHandler = async (_payload, helpers) => {
	const {getWorkerDependencies} = await import('@app/api/worker/WorkerContext');
	const {channelService} = getWorkerDependencies();
	await runSoverixAutomationTick({channelService, logger: helpers.logger});
};
