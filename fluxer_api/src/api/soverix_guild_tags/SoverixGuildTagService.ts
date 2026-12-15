// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import {profileSubstringBlocklistCache} from '@app/api/middleware/ProfileSubstringBlocklistCache';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {
	guildTagBlockedError,
	guildTagCooldownError,
	guildTagStaffDisabledError,
	guildTagsDisabledError,
	guildTagUnavailableError,
} from '@app/api/soverix_guild_tags/SoverixGuildTagErrors';
import {enqueueSoverixGuildTagSync} from '@app/api/soverix_guild_tags/SoverixGuildTagHooks';
import {soverixGuildTagRepository as tags} from '@app/api/soverix_guild_tags/SoverixGuildTagRepository';
import {isSoverixGuildTagBlocked} from '@app/api/soverix_guild_tags/SoverixGuildTagRules';
import {activeSoverixGuildTag, syncSoverixGuildTagForUser} from '@app/api/soverix_guild_tags/SoverixGuildTagSync';
import type {SoverixGuildTagRow} from '@app/api/soverix_guild_tags/SoverixGuildTagTables';
import {GuildFeatures} from '@fluxer/constants/src/GuildConstants';
import {SOVERIX_GUILD_TAG_COOLDOWN_MS} from '@fluxer/constants/src/SoverixGuildTagConstants';
import {UnknownGuildError} from '@fluxer/errors/src/domains/guild/UnknownGuildError';
import type {
	SoverixGuildTagAssignRequest,
	SoverixGuildTagCardResponse,
	SoverixGuildTagPartial,
	SoverixGuildTagSettingsResponse,
	SoverixGuildTagUpdateRequest,
	SoverixOwnGuildTagResponse,
} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';

function nextChangeAt(row: SoverixGuildTagRow | null): Date | null {
	if (!row?.changed_at) return null;
	const next = new Date(row.changed_at.getTime() + SOVERIX_GUILD_TAG_COOLDOWN_MS);
	return next.getTime() > Date.now() ? next : null;
}

export async function assertSoverixGuildTagsEnabled(): Promise<void> {
	if (!(await tags.isEnabled())) throw guildTagsDisabledError();
}

async function assertTagAllowed(tag: string): Promise<void> {
	if (
		isSoverixGuildTagBlocked(tag, await tags.listBlocklist()) ||
		profileSubstringBlocklistCache.containsBannedSubstring('global_name', tag)
	) {
		throw guildTagBlockedError();
	}
}

export function mapSoverixGuildTagSettings(row: SoverixGuildTagRow | null): SoverixGuildTagSettingsResponse {
	return {
		configured: row !== null,
		enabled: row?.enabled ?? false,
		tag: row?.tag ?? null,
		badge: row?.badge ?? null,
		color: row?.color ?? null,
		staff_disabled: Boolean(row?.staff_disabled_at),
		next_change_at: nextChangeAt(row)?.toISOString() ?? null,
	};
}

/** The first setup is free. After that one change (also turning it off or on) is allowed every 24 hours. */
export async function updateSoverixGuildTag(
	guildId: GuildID,
	userId: UserID,
	data: SoverixGuildTagUpdateRequest,
): Promise<SoverixGuildTagRow> {
	const current = await tags.getTag(guildId);
	if (current?.staff_disabled_at) throw guildTagStaffDisabledError();
	if (
		current &&
		current.enabled === data.enabled &&
		current.tag === data.tag &&
		current.badge === data.badge &&
		current.color === data.color
	) {
		return current;
	}
	const blockedUntil = nextChangeAt(current);
	if (blockedUntil) throw guildTagCooldownError(blockedUntil);
	// A tag that was blocked later can still be turned off.
	const granted = current?.staff_granted_tag === data.tag;
	if (!granted && (data.enabled || current?.tag !== data.tag)) await assertTagAllowed(data.tag);
	const now = new Date();
	const row: SoverixGuildTagRow = {
		guild_id: guildId,
		tag: data.tag,
		badge: data.badge,
		color: data.color,
		enabled: data.enabled,
		changed_at: current ? now : null,
		updated_at: now,
		updated_by: userId,
		staff_disabled_at: null,
		staff_disabled_by: null,
		staff_disabled_reason: null,
		staff_granted_tag: current?.staff_granted_tag ?? null,
	};
	await tags.upsertTag(row);
	if (current) await enqueueSoverixGuildTagSync({guildId: guildId.toString()});
	return row;
}

export async function getSoverixGuildTagCard(guildId: GuildID): Promise<SoverixGuildTagCardResponse> {
	const [row, guild] = await Promise.all([tags.getTag(guildId), getGuildRepository().findUnique(guildId)]);
	const tag = activeSoverixGuildTag(row);
	if (!tag || !guild) throw guildTagUnavailableError();
	return {
		tag,
		guild: {
			id: guildId.toString(),
			name: guild.name,
			icon: guild.iconHash,
			member_count: guild.memberCount,
			discoverable: Config.discovery.enabled && guild.features.has(GuildFeatures.DISCOVERABLE),
		},
	};
}

export async function getOwnSoverixGuildTag(userId: UserID): Promise<SoverixOwnGuildTagResponse> {
	const guildIds = await getUserRepository().getUserGuildIds(userId);
	const [selection, rows] = await Promise.all([tags.getSelection(userId), tags.getTags(guildIds)]);
	return {
		selected_guild_id: selection?.guild_id.toString() ?? null,
		options: rows.map(activeSoverixGuildTag).filter((tag): tag is SoverixGuildTagPartial => tag !== null),
	};
}

export async function selectOwnSoverixGuildTag(userId: UserID, guildId: GuildID | null): Promise<void> {
	if (guildId === null) {
		const selection = await tags.getSelection(userId);
		if (selection) await tags.clearSelection(userId, selection.guild_id);
	} else {
		const [row, member] = await Promise.all([tags.getTag(guildId), getGuildRepository().getMember(guildId, userId)]);
		if (!member || !activeSoverixGuildTag(row)) throw guildTagUnavailableError();
		await tags.select(userId, guildId);
	}
	await syncSoverixGuildTagForUser(userId);
}

/** Staff action: ignores the cooldown and does not start one. */
export async function setSoverixGuildTagStaffDisabled(
	guildId: GuildID,
	staff: {disabled: boolean; adminUserId: UserID; reason: string | null},
): Promise<SoverixGuildTagRow> {
	const current = await tags.getTag(guildId);
	if (!current) throw guildTagUnavailableError();
	const row: SoverixGuildTagRow = {
		...current,
		staff_disabled_at: staff.disabled ? new Date() : null,
		staff_disabled_by: staff.disabled ? staff.adminUserId : null,
		staff_disabled_reason: staff.disabled ? staff.reason : null,
	};
	await tags.upsertTag(row);
	await enqueueSoverixGuildTagSync({guildId: guildId.toString()});
	return row;
}

/**
 * Staff gives a guild a tag and turns it on, reserved tags included. Ignores the blocklist and the cooldown, and
 * does not start one. A staff-disabled tag stays disabled until staff restores it.
 */
export async function assignSoverixGuildTag(
	guildId: GuildID,
	adminUserId: UserID,
	data: SoverixGuildTagAssignRequest,
): Promise<{row: SoverixGuildTagRow; previousTag: string | null; reserved: boolean}> {
	if (!(await getGuildRepository().findUnique(guildId))) throw new UnknownGuildError();
	const current = await tags.getTag(guildId);
	const row: SoverixGuildTagRow = {
		guild_id: guildId,
		tag: data.tag,
		badge: data.badge,
		color: data.color,
		enabled: true,
		changed_at: current?.changed_at ?? null,
		updated_at: new Date(),
		updated_by: adminUserId,
		staff_disabled_at: current?.staff_disabled_at ?? null,
		staff_disabled_by: current?.staff_disabled_by ?? null,
		staff_disabled_reason: current?.staff_disabled_reason ?? null,
		staff_granted_tag: data.tag,
	};
	await tags.upsertTag(row);
	await enqueueSoverixGuildTagSync({guildId: guildId.toString()});
	return {
		row,
		previousTag: current?.tag ?? null,
		reserved: isSoverixGuildTagBlocked(data.tag, await tags.listBlocklist()),
	};
}

export async function setSoverixGuildTagsEnabled(enabled: boolean): Promise<void> {
	await tags.setEnabled(enabled);
	await enqueueSoverixGuildTagSync({all: true});
}
