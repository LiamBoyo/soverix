// SPDX-License-Identifier: AGPL-3.0-or-later

import {createChannelID, createRoleID, type GuildID, guildIdToRoleId, type UserID} from '@app/api/BrandedTypes';
import {getChannelRepository, getGuildAuditLogService, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import type {GuildMember} from '@app/api/models/GuildMember';
import {findSoverixGuildChannel} from '@app/api/soverix_automation/SoverixAutomationChannels';
import {getSoverixLevelHotStore} from '@app/api/soverix_levels/SoverixLevelHotStore';
import {getSoverixLevelConfig} from '@app/api/soverix_levels/SoverixLevelService';
import {
	canSoverixHomeBaseView,
	findSoverixHomeBaseWarning,
	getSoverixHomeBase,
	getSoverixViewableChannels,
} from '@app/api/soverix_server_home/SoverixServerHomeAccess';
import {
	isSoverixHomeBlockOn,
	readSoverixHomeBlocks,
	readSoverixHomeTeam,
	type SoverixHomeStoredBlock,
	writeSoverixHomeBlocks,
} from '@app/api/soverix_server_home/SoverixServerHomeBlocks';
import {
	assertSoverixHomeEmailAllowed,
	assertSoverixHomeNoticeAllowed,
	checkSoverixHomeLink,
	checkSoverixHomeProfile,
	isSoverixHomeEmailBlocked,
	isSoverixHomeLinkBlocked,
	isSoverixHomeProfileBlocked,
	isSoverixHomeTextBlocked,
} from '@app/api/soverix_server_home/SoverixServerHomeContent';
import {getSoverixHomeCover} from '@app/api/soverix_server_home/SoverixServerHomeCover';
import {
	homeChannelUnavailableError,
	homeDisabledError,
	homeNotAvailableError,
	homeRoleUnavailableError,
} from '@app/api/soverix_server_home/SoverixServerHomeErrors';
import {
	describeSoverixHomeTeam,
	getSoverixHomeNewcomers,
	getSoverixHomeRanking,
	isSoverixHomeUnderRaid,
} from '@app/api/soverix_server_home/SoverixServerHomePeople';
import {
	soverixServerHomeRepository as homes,
	type SoverixHomeRow,
} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import {
	announceSoverixHomeTeam,
	mergeSoverixHomeTeam,
} from '@app/api/soverix_server_home/SoverixServerHomeTeamSettings';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {ChannelTypes} from '@fluxer/constants/src/ChannelConstants';
import {SOVERIX_HOME_AUDIT_KEYS} from '@fluxer/constants/src/SoverixServerHomeConstants';
import type {
	SoverixHomeBlock,
	SoverixHomeLink,
	SoverixHomeNewcomersResponse,
	SoverixHomeRankingResponse,
	SoverixHomeResponse,
	SoverixHomeSettingsResponse,
	SoverixHomeUpdateRequest,
	SoverixHomeWarning,
} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';

export async function assertSoverixHomeEnabled(): Promise<void> {
	if (!(await homes.isEnabled())) throw homeDisabledError();
}

const isRankingOffered = async () => (await getSoverixLevelConfig()).mode === 'on';

// What members see

/** Without what this member may not see: links to hidden channels, and what the instance forbids by now. */
async function visibleBlock(
	{enabled: _enabled, team_members: members, ...block}: SoverixHomeStoredBlock,
	viewer: GuildMember,
): Promise<SoverixHomeBlock | null> {
	if (block.type === 'notice') return block.text && !isSoverixHomeTextBlocked(block.text) ? block : null;
	if (block.type === 'team') {
		const team = (await describeSoverixHomeTeam(viewer.guildId, members ?? [])).filter(
			({title, member}) => member && !isSoverixHomeTextBlocked(title),
		);
		return team.length > 0 ? {...block, team} : null;
	}
	if (block.type === 'contact') {
		const email = block.email && !isSoverixHomeEmailBlocked(block.email) ? block.email : null;
		const profiles = (block.profiles ?? []).filter((profile) => !isSoverixHomeProfileBlocked(profile));
		return email || profiles.length > 0 ? {...block, email, profiles} : null;
	}
	if (block.type !== 'links') return block;
	const allowed = (block.links ?? []).filter((link) => !isSoverixHomeLinkBlocked(link));
	const viewable = allowed.some((link) => link.channel_id !== null)
		? await getSoverixViewableChannels(viewer.guildId, viewer.userId)
		: null;
	const links = allowed.filter(
		({channel_id: id}) => id === null || viewable?.has(createChannelID(BigInt(id))) === true,
	);
	return links.length > 0 ? {...block, links} : null;
}

export async function getSoverixHome(viewer: GuildMember): Promise<SoverixHomeResponse> {
	const row = await homes.get(viewer.guildId);
	if (!row?.enabled) return {enabled: false, open_on_join: false, blocks: [], cover: null};
	const [ranking, raid] = await Promise.all([isRankingOffered(), isSoverixHomeUnderRaid(row)]);
	const shown = readSoverixHomeBlocks(row).filter(
		({type, enabled}) => enabled && (type !== 'ranking' || ranking) && (type !== 'newcomers' || !raid),
	);
	const blocks = await Promise.all(shown.map((block) => visibleBlock(block, viewer)));
	return {
		enabled: true,
		open_on_join: row.open_on_join,
		blocks: blocks.filter((block) => block !== null),
		cover: isSoverixHomeBlockOn(row, 'hero') ? await getSoverixHomeCover(viewer.guildId) : null,
	};
}

export async function getSoverixHomePeopleBlock(
	type: 'ranking' | 'newcomers',
	viewer: GuildMember,
): Promise<SoverixHomeRankingResponse | SoverixHomeNewcomersResponse> {
	const row = await homes.get(viewer.guildId);
	if (!isSoverixHomeBlockOn(row, type)) throw homeNotAvailableError();
	if (type === 'newcomers') return await getSoverixHomeNewcomers(row, viewer);
	if (!(await isRankingOffered())) throw homeNotAvailableError();
	return await getSoverixHomeRanking(row, viewer);
}

// Settings

const linkChannelsOf = (blocks: ReadonlyArray<SoverixHomeStoredBlock>) =>
	blocks.flatMap((block) => block.links ?? []).flatMap((link) => link.channel_id ?? []);

async function assertChannelsAllowed(
	guildId: GuildID,
	userId: UserID,
	previous: ReadonlyArray<SoverixHomeStoredBlock>,
	next: ReadonlyArray<SoverixHomeStoredBlock>,
): Promise<void> {
	const known = new Set(linkChannelsOf(previous));
	const added = linkChannelsOf(next).filter((id) => !known.has(id));
	if (added.length === 0) return;
	const viewable = await getSoverixViewableChannels(guildId, userId);
	for (const id of added) {
		const channelId = createChannelID(BigInt(id));
		const channel = viewable.has(channelId) ? await findSoverixGuildChannel(guildId, channelId) : null;
		if (!channel || channel.type === ChannelTypes.GUILD_CATEGORY) throw homeChannelUnavailableError(id);
	}
}

/** The requested blocks in their order. The ones that are not in the request follow as they were. */
async function mergeBlocks(
	guildId: GuildID,
	userId: UserID,
	previous: ReadonlyArray<SoverixHomeStoredBlock>,
	requested: NonNullable<SoverixHomeUpdateRequest['blocks']>,
): Promise<Array<SoverixHomeStoredBlock>> {
	const next: Array<SoverixHomeStoredBlock> = [];
	for (const {type, enabled, text, links, team, email, profiles} of requested) {
		const block: SoverixHomeStoredBlock = {...previous.find((candidate) => candidate.type === type), type, enabled};
		if (type === 'notice' && text !== undefined) block.text = text;
		if (type === 'links' && links) {
			block.links = links.map((link) =>
				checkSoverixHomeLink(guildId, userId, {...link, channel_id: link.channel_id?.toString() ?? null}),
			);
		}
		if (type === 'team' && team) {
			block.team_members = await mergeSoverixHomeTeam(guildId, userId, block.team_members ?? [], team);
		}
		if (type === 'contact') {
			if (email) assertSoverixHomeEmailAllowed(guildId, userId, email);
			if (email !== undefined) block.email = email;
			if (profiles) block.profiles = profiles.map((profile) => checkSoverixHomeProfile(guildId, userId, profile));
		}
		next.push(block);
	}
	const notice = next.find((block) => block.type === 'notice')?.text ?? '';
	if (notice !== previous.find((block) => block.type === 'notice')?.text) {
		await assertSoverixHomeNoticeAllowed(guildId, userId, notice);
	}
	const merged = [...next, ...previous.filter((block) => !next.some(({type}) => type === block.type))];
	await assertChannelsAllowed(guildId, userId, previous, merged);
	return merged;
}

const describeLink = (link: SoverixHomeLink) => `${link.label}: ${link.url ?? `<#${link.channel_id}>`}`;

function auditSnapshot(row: SoverixHomeRow | null): Record<string, unknown> {
	const blocks = readSoverixHomeBlocks(row);
	const links = blocks.flatMap((block) => block.links ?? []);
	return {
		[SOVERIX_HOME_AUDIT_KEYS.enabled]: row?.enabled ?? false,
		[SOVERIX_HOME_AUDIT_KEYS.open_on_join]: row?.open_on_join ?? true,
		[SOVERIX_HOME_AUDIT_KEYS.base_role_id]: row?.base_role_id?.toString() ?? null,
		[SOVERIX_HOME_AUDIT_KEYS.blocks]: blocks.flatMap((block) => (block.enabled ? block.type : [])).join(', ') || null,
		[SOVERIX_HOME_AUDIT_KEYS.notice]: blocks.find((block) => block.type === 'notice')?.text || null,
		[SOVERIX_HOME_AUDIT_KEYS.links]: links.map(describeLink).join('\n') || null,
	};
}

/** Only that it changed. The log is kept for long: people who left and old addresses should not stay in it. */
function privateChanges(before: SoverixHomeRow | null, after: SoverixHomeRow) {
	const team = (row: SoverixHomeRow | null) =>
		JSON.stringify(readSoverixHomeTeam(row).map(({entry_id, title}) => [entry_id, title]));
	const contact = (row: SoverixHomeRow | null) => {
		const block = readSoverixHomeBlocks(row).find(({type}) => type === 'contact');
		return JSON.stringify([block?.email, block?.profiles]);
	};
	return [
		...(team(before) === team(after) ? [] : [{key: SOVERIX_HOME_AUDIT_KEYS.team, new_value: true}]),
		...(contact(before) === contact(after) ? [] : [{key: SOVERIX_HOME_AUDIT_KEYS.contact, new_value: true}]),
	];
}

/** Nothing stays behind of a block that is turned off, or that was counted for another base role. */
async function clearOutdated(before: SoverixHomeRow | null, after: SoverixHomeRow): Promise<void> {
	const store = getSoverixLevelHotStore();
	if (!store || !before) return;
	const guildId = after.guild_id.toString();
	if (!isSoverixHomeBlockOn(after, 'ranking') || before.base_role_id !== after.base_role_id) {
		await store.clearHomeActivity(guildId);
	}
	if (!isSoverixHomeBlockOn(after, 'newcomers')) await store.clearHomeNewcomers(guildId);
}

/** Call it under the update lock of the guild. */
export async function updateSoverixHome(
	guildId: GuildID,
	userId: UserID,
	request: SoverixHomeUpdateRequest,
): Promise<void> {
	const row = await homes.get(guildId);
	let baseRoleId = row?.base_role_id ?? null;
	if (request.base_role_id !== undefined) {
		const wanted = request.base_role_id === null ? null : createRoleID(request.base_role_id);
		const next = wanted === guildIdToRoleId(guildId) ? null : wanted;
		if (next !== null && next !== baseRoleId) {
			const role = await getGuildRepository().getRole(next, guildId);
			if (!role || role.isManaged) throw homeRoleUnavailableError();
		}
		baseRoleId = next;
	}
	const previous = readSoverixHomeBlocks(row);
	const blocks = request.blocks ? await mergeBlocks(guildId, userId, previous, request.blocks) : previous;
	const updated: SoverixHomeRow = {
		guild_id: guildId,
		enabled: request.enabled ?? row?.enabled ?? false,
		open_on_join: request.open_on_join ?? row?.open_on_join ?? true,
		base_role_id: baseRoleId,
		blocks: writeSoverixHomeBlocks(row, blocks),
		updated_by: userId,
		updated_at: new Date(),
	};
	await homes.upsert(updated);
	await clearOutdated(row, updated);
	await announceSoverixHomeTeam(updated);
	const auditLog = getGuildAuditLogService();
	const changes = [
		...(auditLog.computeChanges(auditSnapshot(row), auditSnapshot(updated)) ?? []),
		...privateChanges(row, updated),
	];
	if (changes.length === 0) return;
	await auditLog.record({guildId, userId, action: AuditLogActionType.GUILD_UPDATE, targetId: guildId, changes});
}

async function linkWarnings(
	guildId: GuildID,
	row: SoverixHomeRow | null,
	blocks: ReadonlyArray<SoverixHomeStoredBlock>,
): Promise<Array<SoverixHomeWarning>> {
	const ids = [...new Set(linkChannelsOf(blocks))];
	if (!row || ids.length === 0) return [];
	const base = await getSoverixHomeBase(row);
	const channels = await getChannelRepository().channelData.listChannels(ids.map((id) => createChannelID(BigInt(id))));
	return ids.flatMap((id): Array<SoverixHomeWarning> => {
		const channel = channels.find((candidate) => candidate.id.toString() === id && candidate.guildId === guildId);
		if (!channel) return [{code: 'link_missing', channel_id: id}];
		return base && !canSoverixHomeBaseView(base, channel) ? [{code: 'link_hidden', channel_id: id}] : [];
	});
}

export async function getSoverixHomeSettings(guildId: GuildID): Promise<SoverixHomeSettingsResponse> {
	const row = await homes.get(guildId);
	const blocks = readSoverixHomeBlocks(row);
	const baseWarning = await findSoverixHomeBaseWarning(guildId, row?.base_role_id ?? null);
	const warnings: Array<SoverixHomeWarning> = baseWarning ? [baseWarning] : [];
	if (!(await isRankingOffered())) warnings.push({code: 'levels_off'});
	warnings.push(...(await linkWarnings(guildId, row, blocks)));
	for (const {type, text, links, team_members: team, email, profiles} of blocks) {
		if (type === 'notice' && text && isSoverixHomeTextBlocked(text)) warnings.push({code: 'content_blocked', type});
		if (type === 'links' && links?.some(isSoverixHomeLinkBlocked)) warnings.push({code: 'content_blocked', type});
		if (type === 'team' && team?.some(({title}) => isSoverixHomeTextBlocked(title))) {
			warnings.push({code: 'content_blocked', type});
		}
		if (
			type === 'contact' &&
			((email && isSoverixHomeEmailBlocked(email)) || profiles?.some(isSoverixHomeProfileBlocked))
		) {
			warnings.push({code: 'content_blocked', type});
		}
	}
	return {
		enabled: row?.enabled ?? false,
		open_on_join: row?.open_on_join ?? true,
		base_role_id: row?.base_role_id?.toString() ?? null,
		blocks: await Promise.all(
			blocks.map(async ({team_members: team, ...block}) =>
				team ? {...block, team: await describeSoverixHomeTeam(guildId, team)} : block,
			),
		),
		cover: await getSoverixHomeCover(guildId),
		warnings,
	};
}
