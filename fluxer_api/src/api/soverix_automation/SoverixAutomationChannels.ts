// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ChannelID, GuildID} from '@app/api/BrandedTypes';
import {guildIdToRoleId} from '@app/api/BrandedTypes';
import {getChannelRepository, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import type {Channel} from '@app/api/models/Channel';
import {ChannelTypes, Permissions} from '@fluxer/constants/src/ChannelConstants';

/*
 * The system account is no member: no role and no overwrite can stop it. It can write exactly where the channel
 * exists, belongs to the community and holds messages.
 */
const MESSAGE_CHANNEL_TYPES: ReadonlySet<number> = new Set([ChannelTypes.GUILD_TEXT, ChannelTypes.GUILD_ANNOUNCEMENT]);

export async function findSoverixGuildChannel(guildId: GuildID, channelId: ChannelID): Promise<Channel | null> {
	const channel = await getChannelRepository().channelData.findUnique(channelId);
	return channel?.guildId === guildId ? channel : null;
}

export async function findSoverixAutomationChannel(guildId: GuildID, channelId: ChannelID): Promise<Channel | null> {
	const channel = await findSoverixGuildChannel(guildId, channelId);
	return channel && MESSAGE_CHANNEL_TYPES.has(channel.type) ? channel : null;
}

/** Permissions of a member without any role. */
export async function getSoverixEveryonePermissions(guildId: GuildID): Promise<bigint> {
	return (await getGuildRepository().getRole(guildIdToRoleId(guildId), guildId))?.permissions ?? 0n;
}

export function canEveryoneViewSoverixChannel(channel: Channel, guildId: GuildID, everyone: bigint): boolean {
	if ((everyone & Permissions.ADMINISTRATOR) !== 0n) return true;
	const overwrite = channel.permissionOverwrites.get(guildIdToRoleId(guildId));
	const permissions = overwrite ? (everyone & ~overwrite.deny) | overwrite.allow : everyone;
	return (permissions & Permissions.VIEW_CHANNEL) !== 0n;
}
