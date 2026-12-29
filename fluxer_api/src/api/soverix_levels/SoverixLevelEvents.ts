// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID} from '@app/api/BrandedTypes';
import type {Channel} from '@app/api/models/Channel';
import type {Message} from '@app/api/models/Message';
import type {User} from '@app/api/models/User';
import {getSoverixLevelHotStore} from '@app/api/soverix_levels/SoverixLevelHotStore';
import {soverixLevelRepository as repo} from '@app/api/soverix_levels/SoverixLevelRepository';
import {
	checkContent,
	dayExpiresAt,
	isCountedChannel,
	isCountedMessageType,
	isEligibleUser,
	rollMessageXp,
	utcDay,
} from '@app/api/soverix_levels/SoverixLevelRules';
import {
	creditSoverixXp,
	getSoverixLevelConfig,
	isSoverixGuildEligible,
} from '@app/api/soverix_levels/SoverixLevelService';
import {countSoverixHomeActivity} from '@app/api/soverix_server_home/SoverixServerHomeActivity';

export interface SoverixLevelMessageInput {
	user: User;
	channel: Channel;
	message: Message;
	/** Delivery was suppressed (hidden content): no XP. */
	suppressed: boolean;
}

/**
 * One user message, after it was created and dispatched (via SoverixLevelHooks from MessageSendService.sendMessage).
 * Webhooks, system messages, edits and personal notes never reach it. The result says why a message got what it got.
 */
export async function countSoverixLevelMessage(input: SoverixLevelMessageInput, nowMs = Date.now()): Promise<string> {
	const {user, channel, message} = input;
	if (user.isBot || user.isSystem || message.webhookId !== null || input.suppressed) return 'not_counted';
	if (!isCountedMessageType(message.type) || !isCountedChannel(channel)) return 'not_counted';
	const config = await getSoverixLevelConfig();
	if (config.mode === 'off') return 'off';
	const store = getSoverixLevelHotStore();
	if (!store) return 'off';
	const {tuning} = config;
	if (!isEligibleUser(user, tuning, nowMs)) return 'user';
	if ((await repo.getLevel(user.id))?.excluded) return 'excluded';
	if (!(await isSoverixGuildEligible(store, channel.guildId as GuildID, tuning, nowMs))) return 'guild';
	const hasMedia = message.attachments.length > 0 || message.stickers.length > 0;
	const content = checkContent(message.content, hasMedia, tuning);
	// A forward has no own words.
	const short = content.short || message.messageSnapshots.length > 0;
	const gate = await store.gateMessage({
		userId: user.id.toString(),
		channelId: channel.id.toString(),
		nowMs,
		day: utcDay(nowMs),
		dayExpiresAt: dayExpiresAt(nowMs),
		contentHash: content.hash,
		short,
		xp: rollMessageXp(tuning),
		cooldownSeconds: tuning.msg_cooldown_s,
		dailyCap: tuning.msg_daily_cap,
		repeatWindow: tuning.repeat_window,
		conversationWindowMs: tuning.conversation_window_min * 60_000,
	});
	if (gate.granted <= 0) return gate.reason;
	const credited = await creditSoverixXp(store, config, {
		userId: user.id,
		xp: gate.granted,
		source: 'msg',
		capHit: gate.dayTotal >= tuning.msg_daily_cap,
		nowMs,
	});
	if (credited) {
		const gain = {userId: user.id.toString(), xp: gate.granted};
		await countSoverixHomeActivity(channel.guildId as GuildID, channel, [gain], nowMs);
	}
	return 'ok';
}
