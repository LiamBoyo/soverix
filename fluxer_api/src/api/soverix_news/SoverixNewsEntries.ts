// SPDX-License-Identifier: AGPL-3.0-or-later

import {randomUUID} from 'node:crypto';
import {Config} from '@app/api/Config';
import {stripAnimationPrefix} from '@app/api/infrastructure/AssetEntitlementUtils';
import type {PreparedAssetUpload} from '@app/api/infrastructure/EntityAssetService';
import {assetReferenceUrl} from '@app/api/instance/InstanceAssetReferences';
import {Logger} from '@app/api/Logger';
import {getSnowflakeService} from '@app/api/middleware/ServiceRegistry';
import {getAssetDeletionQueue, getEntityAssetService} from '@app/api/middleware/ServiceSingletons';
import {
	newsCoverUnusableError,
	newsNoSectionsError,
	newsTooManyEntriesError,
	newsUnknownEntryError,
} from '@app/api/soverix_news/SoverixNewsErrors';
import {withSoverixNewsLock} from '@app/api/soverix_news/SoverixNewsLock';
import {soverixNewsRepository as news, type SoverixNewsEntryRow} from '@app/api/soverix_news/SoverixNewsRepository';
import {
	formatSoverixTag,
	parseSoverixVersion,
	SOVERIX_NEWS_COVER_FORMATS,
	SOVERIX_NEWS_COVER_MAX_BYTES,
	SOVERIX_NEWS_COVER_MIN_WIDTH,
	SOVERIX_NEWS_ENTRIES_MAX,
	SOVERIX_NEWS_POPUP_GAP_DAYS_DEFAULT,
	SOVERIX_NEWS_POPUP_GAP_DAYS_MAX,
} from '@fluxer/constants/src/SoverixNewsConstants';
import {InputValidationError} from '@fluxer/errors/src/domains/core/InputValidationError';
import type {
	SoverixNewsAdminEntry,
	SoverixNewsAdminResponse,
	SoverixNewsContent,
	SoverixNewsCover,
	SoverixNewsEntry,
	SoverixNewsEntryRequest,
	SoverixNewsReleaseFile,
	SoverixNewsStatus,
} from '@fluxer/schema/src/domains/instance/SoverixNewsSchemas';

/* What staff writes, and what a deploy adds as a draft. What users get is in SoverixNewsService. */

export async function getSoverixNewsConfig(): Promise<{enabled: boolean; popupGapDays: number}> {
	const config = await news.getConfig();
	const days = Number(config.get('popup_gap_days') ?? Number.NaN);
	const valid = Number.isInteger(days) && days >= 0 && days <= SOVERIX_NEWS_POPUP_GAP_DAYS_MAX;
	return {
		enabled: config.get('enabled') === 'true',
		popupGapDays: valid ? days : SOVERIX_NEWS_POPUP_GAP_DAYS_DEFAULT,
	};
}

const coverOf = (row: SoverixNewsEntryRow) => (row.cover ? (JSON.parse(row.cover) as SoverixNewsCover) : null);

/**
 * Uploaded like the banner of a community and with the same storage prefix (banners/<id>/<hash>), so the media proxy
 * needs no change. Every upload has a new id, see SoverixServerHomeCover.
 */
const storageKey = ({id, hash}: SoverixNewsCover) => `banners/${id}/${stripAnimationPrefix(hash)}`;

export function mapSoverixNewsEntry(row: SoverixNewsEntryRow): SoverixNewsEntry {
	return {
		...(JSON.parse(row.content) as SoverixNewsContent),
		id: row.entry_id,
		publish_at: row.publish_at?.toISOString() ?? null,
		pinned: row.pinned,
		cover: coverOf(row),
	};
}

function statusOf(row: SoverixNewsEntryRow): SoverixNewsStatus {
	if (!row.publish_at) return 'draft';
	return row.publish_at.getTime() > Date.now() ? 'scheduled' : 'published';
}

function mapAdminEntry(row: SoverixNewsEntryRow): SoverixNewsAdminEntry {
	const entry = mapSoverixNewsEntry(row);
	return {
		...entry,
		status: statusOf(row),
		release: row.release,
		min_client_version: row.min_client_version,
		instant: row.instant,
		source: row.source,
		cover_url: entry.cover && `${assetReferenceUrl(storageKey(entry.cover), Config.endpoints.media)}.webp?size=640`,
		updated_at: row.updated_at.toISOString(),
	};
}

/** Drafts and scheduled entries first, then the newest. */
export async function getSoverixNewsAdminView(): Promise<SoverixNewsAdminResponse> {
	const [config, rows] = await Promise.all([getSoverixNewsConfig(), news.listEntries()]);
	const version = parseSoverixVersion(process.env.BUILD_VERSION?.trim());
	const rank = (row: SoverixNewsEntryRow) => row.publish_at?.getTime() ?? Number.MAX_SAFE_INTEGER;
	return {
		enabled: config.enabled,
		popup_gap_days: config.popupGapDays,
		server_version: version && formatSoverixTag(version),
		entries: rows
			.sort((a, b) => rank(b) - rank(a) || b.created_at.getTime() - a.created_at.getTime())
			.map(mapAdminEntry),
	};
}

function contentOf({title, intro, cover_alt, sections}: SoverixNewsContent): string {
	return JSON.stringify({title, intro, cover_alt, sections} satisfies SoverixNewsContent);
}

function draftRow(content: SoverixNewsContent, source: SoverixNewsEntryRow['source']): SoverixNewsEntryRow {
	const now = new Date();
	return {
		entry_id: randomUUID(),
		publish_at: null,
		release: null,
		min_client_version: null,
		pinned: false,
		instant: false,
		content: contentOf(content),
		cover: null,
		source,
		created_at: now,
		updated_at: now,
	};
}

const settingsOf = ({release, min_client_version, pinned, instant}: SoverixNewsEntryRequest) => ({
	release,
	min_client_version,
	pinned,
	instant,
});

export async function createSoverixNewsEntry(request: SoverixNewsEntryRequest): Promise<SoverixNewsAdminEntry> {
	return await withSoverixNewsLock('entries', async () => {
		if ((await news.listEntries()).length >= SOVERIX_NEWS_ENTRIES_MAX) throw newsTooManyEntriesError();
		const row = {...draftRow(request, 'admin'), ...settingsOf(request)};
		await news.upsertEntry(row);
		return mapAdminEntry(row);
	});
}

async function changeEntry(
	id: string,
	change: (row: SoverixNewsEntryRow) => Partial<SoverixNewsEntryRow>,
): Promise<{before: SoverixNewsEntryRow; after: SoverixNewsAdminEntry}> {
	return await withSoverixNewsLock('entries', async () => {
		const before = await news.getEntry(id);
		if (!before) throw newsUnknownEntryError();
		const row = {...before, ...change(before), updated_at: new Date()};
		const after = mapAdminEntry(row);
		if (row.publish_at && after.sections.length === 0) throw newsNoSectionsError();
		await news.upsertEntry(row);
		return {before, after};
	});
}

export async function updateSoverixNewsEntry(id: string, request: SoverixNewsEntryRequest) {
	return (await changeEntry(id, () => ({content: contentOf(request), ...settingsOf(request)}))).after;
}

/** Without a time, or with one that has passed: now. A date in the past would count as old news for new users. */
export async function publishSoverixNewsEntry(id: string, publishAt: Date | null) {
	const now = new Date();
	const time = publishAt && publishAt > now ? publishAt : now;
	return (await changeEntry(id, () => ({publish_at: time}))).after;
}

/** Back to a draft. Users who have read it do not get it again when it is published later. */
export async function unpublishSoverixNewsEntry(id: string) {
	return (await changeEntry(id, () => ({publish_at: null}))).after;
}

/** The row is changed by now, so a failure must not undo it. It only leaves a file behind. */
async function releaseCover(row: SoverixNewsEntryRow, reason: string): Promise<void> {
	const cover = coverOf(row);
	if (!cover) return;
	const s3Key = storageKey(cover);
	try {
		await getAssetDeletionQueue().queueDeletion({
			s3Key,
			cdnUrl: assetReferenceUrl(s3Key, Config.endpoints.media),
			reason,
		});
	} catch (error) {
		Logger.error({error, s3Key}, 'Could not queue the cover of a news entry for deletion');
	}
}

export async function deleteSoverixNewsEntry(id: string): Promise<SoverixNewsAdminEntry> {
	const row = await withSoverixNewsLock('entries', async () => {
		const found = await news.getEntry(id);
		if (!found) throw newsUnknownEntryError();
		await news.deleteEntry(id);
		return found;
	});
	await releaseCover(row, 'soverix_news_entry_deleted');
	return mapAdminEntry(row);
}

async function upload(coverId: bigint, base64Image: string): Promise<PreparedAssetUpload> {
	if (Buffer.byteLength(base64Image, 'base64') > SOVERIX_NEWS_COVER_MAX_BYTES) throw newsCoverUnusableError();
	try {
		return await getEntityAssetService().prepareAssetUpload({
			assetType: 'banner',
			entityType: 'guild',
			entityId: coverId,
			previousHash: null,
			base64Image,
			errorPath: 'image',
		});
	} catch (error) {
		throw error instanceof InputValidationError ? newsCoverUnusableError() : error;
	}
}

/** `image`: base64. Only the write takes the lock: the upload can outlast it. */
export async function setSoverixNewsCover(id: string, image: string): Promise<SoverixNewsAdminEntry> {
	if (!(await news.getEntry(id))) throw newsUnknownEntryError();
	const coverId = await getSnowflakeService().generate();
	const prepared = await upload(coverId, image);
	const {newHash: hash, format, width, height} = prepared;
	let changed: Awaited<ReturnType<typeof changeEntry>>;
	try {
		const usable = SOVERIX_NEWS_COVER_FORMATS.includes(format ?? '') && (width ?? 0) >= SOVERIX_NEWS_COVER_MIN_WIDTH;
		if (!hash || !usable || !width || !height) throw newsCoverUnusableError();
		const cover: SoverixNewsCover = {id: coverId.toString(), hash, width, height};
		changed = await changeEntry(id, () => ({cover: JSON.stringify(cover)}));
	} catch (error) {
		await getEntityAssetService().rollbackAssetUpload(prepared);
		throw error;
	}
	await releaseCover(changed.before, 'soverix_news_cover_replaced');
	return changed.after;
}

export async function removeSoverixNewsCover(id: string): Promise<SoverixNewsAdminEntry> {
	const {before, after} = await changeEntry(id, () => ({cover: null}));
	await releaseCover(before, 'soverix_news_cover_removed');
	return after;
}

export type SoverixNewsImportResult =
	| {result: 'created'; release: string; entry_id: string}
	| {result: 'skipped' | 'exists'; release: string};

/**
 * Adds the text of a release as a draft, never published. Does nothing when the release has an entry, or had one that
 * staff deleted. `beforeCreate` runs when a draft will be added, and stops it by throwing.
 */
export async function importSoverixNewsRelease(
	file: SoverixNewsReleaseFile,
	beforeCreate?: () => Promise<void>,
): Promise<SoverixNewsImportResult> {
	const {release} = file;
	if ('skip' in file) return {result: 'skipped', release};
	const rows = await news.listEntries();
	if (rows.some((row) => row.release === release) || (await news.wasImported(release))) {
		return {result: 'exists', release};
	}
	if (rows.length >= SOVERIX_NEWS_ENTRIES_MAX) throw newsTooManyEntriesError();
	await beforeCreate?.();
	const row = {...draftRow(file, 'release'), release, min_client_version: file.min_client_version};
	await news.upsertEntry(row);
	await news.markImported(release);
	return {result: 'created', release, entry_id: row.entry_id};
}
