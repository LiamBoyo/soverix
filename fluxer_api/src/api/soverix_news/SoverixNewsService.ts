// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import type {GatewayDispatchEvent} from '@app/api/constants/Gateway';
import {Logger} from '@app/api/Logger';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import type {User} from '@app/api/models/User';
import {getSoverixNewsConfig, mapSoverixNewsEntry} from '@app/api/soverix_news/SoverixNewsEntries';
import {newsDisabledError, newsStaffOnlyError} from '@app/api/soverix_news/SoverixNewsErrors';
import {withSoverixNewsLock} from '@app/api/soverix_news/SoverixNewsLock';
import {
	soverixNewsRepository as news,
	type SoverixNewsEntryRow,
	type SoverixNewsUserRow,
} from '@app/api/soverix_news/SoverixNewsRepository';
import {
	hasSoverixVersion,
	SOVERIX_NEWS_HISTORY_PAGE,
	SOVERIX_NEWS_STATE_EVENT,
} from '@fluxer/constants/src/SoverixNewsConstants';
import {UserFlags} from '@fluxer/constants/src/UserConstants';
import type {
	SoverixNewsEntry,
	SoverixNewsHistoryResponse,
	SoverixNewsStateEvent,
	SoverixNewsStateResponse,
} from '@fluxer/schema/src/domains/instance/SoverixNewsSchemas';
import {extractTimestampBigInt} from '@fluxer/snowflake/src/SnowflakeUtils';
import {ms} from 'itty-time';

/* What users get: published entries that fit their client, and what they have read. */

type PublishedRow = SoverixNewsEntryRow & {publish_at: Date};

const isPublished = (row: SoverixNewsEntryRow): row is PublishedRow =>
	row.publish_at !== null && row.publish_at.getTime() <= Date.now();

const newestFirst = (a: PublishedRow, b: PublishedRow) =>
	b.publish_at.getTime() - a.publish_at.getTime() || a.entry_id.localeCompare(b.entry_id);

async function listVisible(clientVersion: string | undefined): Promise<Array<PublishedRow>> {
	return (await news.listEntries())
		.filter(isPublished)
		.filter((row) => hasSoverixVersion(clientVersion, row.min_client_version))
		.sort(newestFirst);
}

const idsOf = (text: string | undefined): Set<string> => new Set(text ? (JSON.parse(text) as Array<string>) : []);

/** Only what appeared after the user signed up can be unread. Older entries are in the history and nowhere else. */
function unreadOf(userId: UserID, row: SoverixNewsUserRow | null, visible: Array<PublishedRow>): Array<PublishedRow> {
	const read = idsOf(row?.read_ids);
	const signedUpAt = extractTimestampBigInt(userId);
	return visible
		.filter((entry) => !read.has(entry.entry_id) && entry.publish_at.getTime() > signedUpAt)
		.sort((a, b) => Number(b.pinned) - Number(a.pinned) || newestFirst(a, b));
}

const isStaff = (user: User) => (user.flags & UserFlags.STAFF) === UserFlags.STAFF;

export async function getSoverixNewsState(user: User, clientVersion?: string): Promise<SoverixNewsStateResponse> {
	const [{enabled}, row] = await Promise.all([getSoverixNewsConfig(), news.getUser(user.id)]);
	const unread = enabled ? unreadOf(user.id, row, await listVisible(clientVersion)) : [];
	return {
		enabled,
		can_preview: isStaff(user),
		auto_show: row?.auto_show ?? true,
		unread: unread.map(mapSoverixNewsEntry),
	};
}

async function assertEnabled(): Promise<void> {
	if (!(await getSoverixNewsConfig()).enabled) throw newsDisabledError();
}

/** Everything published for this client, the newest first, read or not. */
export async function getSoverixNewsHistory(
	offset: number,
	clientVersion?: string,
): Promise<SoverixNewsHistoryResponse> {
	await assertEnabled();
	const visible = await listVisible(clientVersion);
	const end = offset + SOVERIX_NEWS_HISTORY_PAGE;
	return {entries: visible.slice(offset, end).map(mapSoverixNewsEntry), has_more: visible.length > end};
}

/** Drafts and scheduled entries, for staff to look at in the real window. Also while the feature is turned off. */
export async function getSoverixNewsDrafts(user: User): Promise<Array<SoverixNewsEntry>> {
	if (!isStaff(user)) throw newsStaffOnlyError();
	return (await news.listEntries())
		.filter((row) => !isPublished(row))
		.sort((a, b) => b.updated_at.getTime() - a.updated_at.getTime())
		.map(mapSoverixNewsEntry);
}

async function changeUser(
	userId: UserID,
	change: (row: SoverixNewsUserRow) => Promise<Partial<SoverixNewsUserRow> | null>,
): Promise<boolean> {
	return await withSoverixNewsLock(`user:${userId}`, async () => {
		const row = (await news.getUser(userId)) ?? {
			user_id: userId,
			read_ids: '[]',
			popup_ids: '[]',
			last_popup_at: null,
			auto_show: true,
			updated_at: new Date(),
		};
		const changes = await change(row);
		if (!changes) return false;
		await news.upsertUser({...row, ...changes, updated_at: new Date()});
		return true;
	});
}

/** The other devices of the user. A lost event only means that they learn it with their next request. */
async function tellSessions(userId: UserID, data: SoverixNewsStateEvent): Promise<void> {
	try {
		await getGatewayService().dispatchPresence({userId, event: SOVERIX_NEWS_STATE_EVENT as GatewayDispatchEvent, data});
	} catch (error) {
		Logger.warn({error, userId: userId.toString()}, 'Could not send the Soverix news state');
	}
}

/**
 * Whether the window may open by itself now, and if so, takes the turn: a second device that starts at the same time
 * gets false. The pause between two windows belongs to the user, not to the device. An instant entry ignores the pause
 * once; nothing ignores the switch of the user.
 */
export async function takeSoverixNewsPopup(userId: UserID, clientVersion?: string): Promise<boolean> {
	const {enabled, popupGapDays} = await getSoverixNewsConfig();
	if (!enabled) return false;
	const visible = await listVisible(clientVersion);
	return await changeUser(userId, async (row) => {
		const unread = unreadOf(userId, row, visible);
		if (!row.auto_show || unread.length === 0) return null;
		const popped = idsOf(row.popup_ids);
		const now = new Date();
		const paused = row.last_popup_at && now.getTime() - row.last_popup_at.getTime() < popupGapDays * ms('1 day');
		if (paused && !unread.some((entry) => entry.instant && !popped.has(entry.entry_id))) return null;
		return {last_popup_at: now, popup_ids: JSON.stringify(unread.map((entry) => entry.entry_id))};
	});
}

/** `ids`: what the window has shown. Not "everything": something can be published while it is open. */
export async function markSoverixNewsRead(userId: UserID, ids: ReadonlyArray<string>): Promise<void> {
	await assertEnabled();
	const rows = await news.listEntries();
	const published = new Set(rows.filter(isPublished).map((row) => row.entry_id));
	const existing = new Set(rows.map((row) => row.entry_id));
	const added = ids.filter((id) => published.has(id));
	const changed = await changeUser(userId, async (row) => {
		const read = idsOf(row.read_ids);
		if (added.every((id) => read.has(id))) return null;
		// Deleted entries drop out here, so the list stays as short as the list of entries.
		const kept = [...new Set([...read, ...added])].filter((id) => existing.has(id));
		return {read_ids: JSON.stringify(kept)};
	});
	if (changed) await tellSessions(userId, {read_ids: added});
}

export async function setSoverixNewsAutoShow(userId: UserID, autoShow: boolean): Promise<void> {
	const changed = await changeUser(userId, async (row) => (row.auto_show === autoShow ? null : {auto_show: autoShow}));
	if (changed) await tellSessions(userId, {auto_show: autoShow});
}

/** Account deletion (GDPR). */
export async function deleteSoverixNewsData(userId: UserID): Promise<void> {
	await news.deleteUser(userId);
}

/** For the data export of the user. */
export async function exportSoverixNewsData(userId: UserID) {
	const row = await news.getUser(userId);
	return (
		row && {
			auto_show: row.auto_show,
			read_entry_ids: [...idsOf(row.read_ids)],
			last_shown_at: row.last_popup_at?.toISOString() ?? null,
			updated_at: row.updated_at.toISOString(),
		}
	);
}
