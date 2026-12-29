// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ChannelID, GuildID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import {getChannelRepository} from '@app/api/middleware/ServiceSingletons';
import type {Channel} from '@app/api/models/Channel';
import {getSoverixLevelHotStore} from '@app/api/soverix_levels/SoverixLevelHotStore';
import {utcDay} from '@app/api/soverix_levels/SoverixLevelRules';
import {
	canSoverixHomeBaseView,
	getSoverixHomeBase,
	isSoverixHomeActivityChannel,
} from '@app/api/soverix_server_home/SoverixServerHomeAccess';
import {isSoverixHomeBlockOn} from '@app/api/soverix_server_home/SoverixServerHomeBlocks';
import {soverixServerHomeRepository as homes} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import {ChannelTypes} from '@fluxer/constants/src/ChannelConstants';

export interface SoverixHomeGain {
	userId: string;
	xp: number;
}

const OPEN_THREAD_TYPES: ReadonlySet<number> = new Set([ChannelTypes.PUBLIC_THREAD, ChannelTypes.ANNOUNCEMENT_THREAD]);

/** The channel whose permissions decide. null: activity there is nobody else's business (private threads, DMs). */
async function decidingChannel(channel: Channel): Promise<Channel | null> {
	if (!OPEN_THREAD_TYPES.has(channel.type)) return isSoverixHomeActivityChannel(channel) ? channel : null;
	return channel.parentId && (await getChannelRepository().channelData.findUnique(channel.parentId));
}

/**
 * Counts XP that LevelUP has just paid for the week of this community. It only reads what LevelUP decided: the XP and
 * the level of the user stay as they are, and a failure here never touches them.
 */
export async function countSoverixHomeActivity(
	guildId: GuildID,
	source: Channel | ChannelID,
	gains: ReadonlyArray<SoverixHomeGain>,
	nowMs: number,
): Promise<void> {
	if (gains.length === 0) return;
	try {
		if (!(await homes.isEnabled())) return;
		const row = await homes.get(guildId);
		if (!isSoverixHomeBlockOn(row, 'ranking')) return;
		const channel = typeof source === 'bigint' ? await getChannelRepository().channelData.findUnique(source) : source;
		const deciding = channel && (await decidingChannel(channel));
		const base = deciding && (await getSoverixHomeBase(row));
		if (!base || !canSoverixHomeBaseView(base, deciding)) return;
		await getSoverixLevelHotStore()?.addHomeActivity(guildId.toString(), utcDay(nowMs), gains);
	} catch (error) {
		Logger.warn({error, guildId: guildId.toString()}, 'Could not count activity for a server home');
	}
}
