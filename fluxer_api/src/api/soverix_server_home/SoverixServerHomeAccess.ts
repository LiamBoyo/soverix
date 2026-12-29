// SPDX-License-Identifier: AGPL-3.0-or-later

import {type ChannelID, type GuildID, guildIdToRoleId, type RoleID, type UserID} from '@app/api/BrandedTypes';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import {getChannelRepository, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import type {Channel} from '@app/api/models/Channel';
import type {GuildMember} from '@app/api/models/GuildMember';
import type {GuildRole} from '@app/api/models/GuildRole';
import {getSoverixRolePermissions} from '@app/api/soverix_automation/SoverixAutomationChannels';
import {soverixAutoRoleRepository as autoRoles} from '@app/api/soverix_automation/SoverixAutoRoleRepository';
import type {SoverixHomeRow} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import {ChannelTypes, Permissions} from '@fluxer/constants/src/ChannelConstants';
import {isSoverixAutoRoleDangerous} from '@fluxer/constants/src/SoverixAutoRoleConstants';
import type {SoverixHomeWarning} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';

/*
 * The base role is what an ordinary member of the community has: @everyone, or the role after a verification. Only
 * activity in channels the base role can see counts, and only members with the role see names or are named. So the
 * page never tells that somebody is active in a staff channel, and nobody in a waiting room learns who is inside.
 */

export interface SoverixHomeBase {
	guildId: GuildID;
	role: GuildRole;
	/** Permissions in the community, together with @everyone. */
	permissions: bigint;
}

function baseOf(guildId: GuildID, role: GuildRole, everyone: GuildRole): SoverixHomeBase {
	return {guildId, role, permissions: role.permissions | everyone.permissions};
}

/** null: the role is gone. Then nothing is counted and nobody is named. */
export async function getSoverixHomeBase(row: SoverixHomeRow): Promise<SoverixHomeBase | null> {
	const guildId = row.guild_id;
	const everyone = await getGuildRepository().getRole(guildIdToRoleId(guildId), guildId);
	if (!everyone) return null;
	if (row.base_role_id === null) return baseOf(guildId, everyone, everyone);
	const role = await getGuildRepository().getRole(row.base_role_id, guildId);
	return role && baseOf(guildId, role, everyone);
}

export const hasSoverixHomeBase = ({guildId, role}: SoverixHomeBase, member: GuildMember): boolean =>
	role.id === guildIdToRoleId(guildId) || member.roleIds.has(role.id);

function can(base: SoverixHomeBase, channel: Channel, needed: bigint): boolean {
	if ((base.permissions & Permissions.ADMINISTRATOR) !== 0n) return true;
	return (getSoverixRolePermissions(channel, base.guildId, base.role, base.permissions) & needed) === needed;
}

export const canSoverixHomeBaseView = (base: SoverixHomeBase, channel: Channel): boolean =>
	can(base, channel, Permissions.VIEW_CHANNEL);

const TEXT_TYPES: ReadonlySet<number> = new Set([
	ChannelTypes.GUILD_TEXT,
	ChannelTypes.GUILD_ANNOUNCEMENT,
	ChannelTypes.GUILD_FORUM,
	ChannelTypes.GUILD_MEDIA,
]);
const VOICE_TYPES: ReadonlySet<number> = new Set([ChannelTypes.GUILD_VOICE, ChannelTypes.GUILD_STAGE_VOICE]);

/** Whether somebody with only the base role can write or talk there. */
function canTakePart(base: SoverixHomeBase, channel: Channel): boolean {
	if (TEXT_TYPES.has(channel.type)) return can(base, channel, Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES);
	return VOICE_TYPES.has(channel.type) && can(base, channel, Permissions.VIEW_CHANNEL | Permissions.CONNECT);
}

export const isSoverixHomeActivityChannel = (channel: Channel): boolean =>
	TEXT_TYPES.has(channel.type) || VOICE_TYPES.has(channel.type);

/** Whoever can open the member list of the settings sees names in any case. */
const MODERATOR_PERMISSIONS =
	Permissions.ADMINISTRATOR |
	Permissions.MANAGE_GUILD |
	Permissions.MANAGE_ROLES |
	Permissions.MANAGE_NICKNAMES |
	Permissions.BAN_MEMBERS |
	Permissions.MODERATE_MEMBERS |
	Permissions.KICK_MEMBERS;

export async function getSoverixViewableChannels(guildId: GuildID, userId: UserID): Promise<ReadonlySet<ChannelID>> {
	return new Set(await getGatewayService().getViewableChannels({guildId, userId}));
}

/** Moderators, and members with the base role who really see one of its channels. */
export async function canSeeSoverixHomeNames(base: SoverixHomeBase | null, member: GuildMember): Promise<boolean> {
	const {guildId, userId} = member;
	const permissions = await getGatewayService().getUserPermissions({guildId, userId});
	if ((permissions & MODERATOR_PERMISSIONS) !== 0n) return true;
	if (!base || !hasSoverixHomeBase(base, member)) return false;
	const [viewable, channels] = await Promise.all([
		getSoverixViewableChannels(guildId, userId),
		getChannelRepository().channelData.listGuildChannels(guildId, 'enrolled'),
	]);
	return channels.some(
		(channel) =>
			isSoverixHomeActivityChannel(channel) && viewable.has(channel.id) && canSoverixHomeBaseView(base, channel),
	);
}

/** Warns when the base role is a poor choice, and names a better one: the automatic role if there is one. */
export async function findSoverixHomeBaseWarning(
	guildId: GuildID,
	baseRoleId: RoleID | null,
): Promise<SoverixHomeWarning | null> {
	const [roles, channels, autoRole] = await Promise.all([
		getGuildRepository().listRoles(guildId),
		getChannelRepository().channelData.listGuildChannels(guildId, 'enrolled'),
		autoRoles.getGuild(guildId),
	]);
	const everyone = roles.find((role) => role.id === guildIdToRoleId(guildId));
	if (!everyone) return null;
	const openTo = (role: GuildRole) => {
		const base = baseOf(guildId, role, everyone);
		return channels.filter((channel) => canTakePart(base, channel)).length;
	};
	const current = baseRoleId === null ? everyone : roles.find((role) => role.id === baseRoleId);
	const open = current ? openTo(current) : 0;
	if (open > 1) return null;

	const automatic = new Set(autoRole?.enabled ? autoRole.role_ids : []);
	const better = roles
		.filter((role) => role !== current && !role.isManaged && !isSoverixAutoRoleDangerous(role.permissions))
		.map((role) => ({role, automatic: automatic.has(role.id), channels: openTo(role)}))
		.filter((candidate) => candidate.channels > open)
		.sort(
			(a, b) =>
				Number(b.automatic) - Number(a.automatic) || b.channels - a.channels || a.role.position - b.role.position,
		)[0];
	const suggested = better?.role.id.toString() ?? null;
	if (!current) return {code: 'base_role_missing', suggested_role_id: suggested};
	if (open === 0) return {code: 'base_role_no_channels', suggested_role_id: suggested};
	// One channel is enough for a small community. It is only a sign when another role opens more.
	return suggested === null ? null : {code: 'base_role_few_channels', suggested_role_id: suggested};
}
