// SPDX-License-Identifier: AGPL-3.0-or-later

import {Config} from '@app/api/Config';
import {deleteOneOrMany, fetchMany, fetchOne, upsertOne} from '@app/api/database/CassandraQueryExecution';
import type {PreparedAssetUpload} from '@app/api/infrastructure/EntityAssetService';
import {assetReferenceUrl, assetStorageKey} from '@app/api/instance/InstanceAssetReferences';
import {getSnowflakeService} from '@app/api/middleware/ServiceRegistry';
import {getAssetDeletionQueue, getEntityAssetService} from '@app/api/middleware/ServiceSingletons';
import {
	guildTagIconCategoryInUseError,
	guildTagIconLimitError,
	guildTagIconUnavailableError,
} from '@app/api/soverix_guild_tags/SoverixGuildTagErrors';
import {enqueueSoverixGuildTagSync} from '@app/api/soverix_guild_tags/SoverixGuildTagHooks';
import {soverixGuildTagRepository as tags} from '@app/api/soverix_guild_tags/SoverixGuildTagRepository';
import {
	SoverixGuildTagIconCategories,
	type SoverixGuildTagIconCategoryRow,
	type SoverixGuildTagIconRow,
	SoverixGuildTagIcons,
} from '@app/api/soverix_guild_tags/SoverixGuildTagTables';
import {mapWithConcurrency} from '@app/api/utils/ConcurrencyUtils';
import {
	isSoverixBuiltInBadge,
	SOVERIX_PIXEL_ICON_CATEGORIES_MAX,
	SOVERIX_PIXEL_ICON_MAX_SIZE,
	SOVERIX_PIXEL_ICON_VARIANTS_MAX,
	SOVERIX_PIXEL_ICONS_MAX,
	type SoverixGuildTagBadge,
	soverixPixelBadge,
	soverixPixelBadgePath,
} from '@fluxer/constants/src/SoverixGuildTagConstants';
import {FluxerError} from '@fluxer/errors/src/FluxerError';
import type {SoverixGuildTagIconCategory} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';

/*
 * Pixel icons that staff upload for guild tags. The images use the storage prefix of the upstream custom badges
 * (custom-badges/<id>/<hash>), so the media proxy needs no change. Every upload gets a new id: a deleted image is
 * removed later by a worker, and must not take a new upload of the same file with it.
 * Functions without a `withLock` parameter expect the caller to hold the staff lock when they write.
 */

const FALLBACK_BADGE: SoverixGuildTagBadge = 'star';
const DEFAULT_VARIANT_NAME = 'Default';
const UPLOAD_CONCURRENCY = 5;

const LIST_CATEGORIES = SoverixGuildTagIconCategories.select();
const LIST_ICONS = SoverixGuildTagIcons.select();
const FETCH_ICON = SoverixGuildTagIcons.select({where: SoverixGuildTagIcons.where.eq('icon_id'), limit: 1});

type WithLock = <T>(fn: () => Promise<T>) => Promise<T>;

interface Variant {
	/** Id of the image, not of the icon. */
	id: string;
	name: string;
	hash: string;
}
interface Icon {
	id: bigint;
	categoryId: bigint;
	name: string;
	variants: Array<Variant>;
}
export interface SoverixIconUpload {
	name: string;
	image: string;
}
export interface SoverixIconUploadResult {
	added: number;
	/** Names of the images that could not be used. */
	rejected: Array<string>;
}

const toIcon = (row: SoverixGuildTagIconRow): Icon => ({
	id: row.icon_id,
	categoryId: row.category_id,
	name: row.name,
	variants: JSON.parse(row.variants) as Array<Variant>,
});
const byName = (a: {name: string}, b: {name: string}) => a.name.localeCompare(b.name, 'en', {numeric: true});
const badgeOf = (variant: Variant) => soverixPixelBadge(variant.id, variant.hash);

async function listCategories(): Promise<Array<SoverixGuildTagIconCategoryRow>> {
	const rows = await fetchMany<SoverixGuildTagIconCategoryRow>(LIST_CATEGORIES.bind({}));
	return rows.sort((a, b) => a.position - b.position || byName(a, b));
}

async function listIcons(): Promise<Array<Icon>> {
	return (await fetchMany<SoverixGuildTagIconRow>(LIST_ICONS.bind({}))).map(toIcon).sort(byName);
}

async function findIcon(iconId: bigint): Promise<Icon> {
	const row = await fetchOne<SoverixGuildTagIconRow>(FETCH_ICON.bind({icon_id: iconId}));
	if (!row) throw guildTagIconUnavailableError();
	return toIcon(row);
}

async function findCategory(categoryId: bigint): Promise<SoverixGuildTagIconCategoryRow> {
	const category = (await listCategories()).find((row) => row.category_id === categoryId);
	if (!category) throw guildTagIconUnavailableError();
	return category;
}

async function saveIcon(icon: Icon): Promise<void> {
	await upsertOne(
		SoverixGuildTagIcons.upsertAll({
			icon_id: icon.id,
			category_id: icon.categoryId,
			name: icon.name,
			variants: JSON.stringify(icon.variants),
		}),
	);
}

export async function listSoverixGuildTagIcons(): Promise<Array<SoverixGuildTagIconCategory>> {
	const [categories, icons] = await Promise.all([listCategories(), listIcons()]);
	return categories.map((category) => ({
		id: category.category_id.toString(),
		name: category.name,
		icons: icons
			.filter((icon) => icon.categoryId === category.category_id)
			.map((icon) => ({
				id: icon.id.toString(),
				name: icon.name,
				variants: icon.variants.map((variant) => {
					const badge = badgeOf(variant);
					return {
						id: variant.id,
						badge,
						name: variant.name,
						image_url: assetReferenceUrl(soverixPixelBadgePath(badge)!, Config.endpoints.media),
					};
				}),
			})),
	}));
}

export async function assertSoverixBadgeAvailable(badge: SoverixGuildTagBadge): Promise<void> {
	if (isSoverixBuiltInBadge(badge)) return;
	const known = (await listIcons()).some((icon) => icon.variants.some((variant) => badgeOf(variant) === badge));
	if (!known) throw guildTagIconUnavailableError();
}

export async function createSoverixIconCategory(name: string): Promise<bigint> {
	const categories = await listCategories();
	if (categories.length >= SOVERIX_PIXEL_ICON_CATEGORIES_MAX) {
		throw guildTagIconLimitError('categories', SOVERIX_PIXEL_ICON_CATEGORIES_MAX);
	}
	const id = await getSnowflakeService().generate();
	const position = (categories.at(-1)?.position ?? 0) + 1;
	await upsertOne(SoverixGuildTagIconCategories.upsertAll({category_id: id, name, position}));
	return id;
}

export async function updateSoverixIconCategory(
	categoryId: bigint,
	patch: {name?: string; move?: 'up' | 'down'},
): Promise<void> {
	const category = await findCategory(categoryId);
	if (patch.name !== undefined) {
		await upsertOne(SoverixGuildTagIconCategories.upsertAll({...category, name: patch.name}));
	}
	if (patch.move === undefined) return;
	const ordered = await listCategories();
	const from = ordered.findIndex((row) => row.category_id === categoryId);
	const to = from + (patch.move === 'up' ? -1 : 1);
	if (to < 0 || to >= ordered.length) return;
	ordered.splice(to, 0, ...ordered.splice(from, 1));
	for (const [index, row] of ordered.entries()) {
		if (row.position !== index + 1) {
			await upsertOne(SoverixGuildTagIconCategories.upsertAll({...row, position: index + 1}));
		}
	}
}

export async function deleteSoverixIconCategory(categoryId: bigint): Promise<string> {
	const {name} = await findCategory(categoryId);
	if ((await listIcons()).some((icon) => icon.categoryId === categoryId)) throw guildTagIconCategoryInUseError();
	await deleteOneOrMany(SoverixGuildTagIconCategories.deleteByPk({category_id: categoryId}));
	return name;
}

/** Returns null when the image cannot be used. */
async function uploadImage({name, image}: SoverixIconUpload): Promise<Variant | null> {
	const assets = getEntityAssetService();
	const id = await getSnowflakeService().generate();
	let prepared: PreparedAssetUpload;
	try {
		prepared = await assets.prepareAssetUpload({
			assetType: 'custom_badge',
			entityType: 'instance',
			entityId: id,
			previousHash: null,
			base64Image: image,
			errorPath: 'image',
		});
	} catch (error) {
		if (error instanceof FluxerError && error.status < 500) return null;
		throw error;
	}
	const size = Math.max(prepared.width ?? 0, prepared.height ?? 0);
	if (prepared.format !== 'png' || prepared.isAnimated || size > SOVERIX_PIXEL_ICON_MAX_SIZE || !prepared.newHash) {
		await assets.rollbackAssetUpload(prepared);
		return null;
	}
	return {id: id.toString(), name, hash: prepared.newHash};
}

/** A bad image does not stop the others. */
async function uploadImages(uploads: ReadonlyArray<SoverixIconUpload>) {
	const results = await mapWithConcurrency(uploads, UPLOAD_CONCURRENCY, uploadImage);
	const stored = results.filter((variant): variant is Variant => variant !== null);
	const rejected = uploads.filter((_, index) => results[index] === null).map(({name}) => name);
	return {stored, rejected};
}

/** Each image becomes a new icon. Only the write takes the lock: the uploads can outlast it. */
export async function createSoverixIcons(
	categoryId: bigint,
	uploads: ReadonlyArray<SoverixIconUpload>,
	withLock: WithLock,
): Promise<SoverixIconUploadResult> {
	const assertRoom = async (count: number) => {
		await findCategory(categoryId);
		if ((await listIcons()).length + count > SOVERIX_PIXEL_ICONS_MAX) {
			throw guildTagIconLimitError('icons', SOVERIX_PIXEL_ICONS_MAX);
		}
	};
	await assertRoom(uploads.length);
	const {stored, rejected} = await uploadImages(uploads);
	await withLock(async () => {
		await assertRoom(stored.length);
		for (const image of stored) {
			const variants = [{...image, name: DEFAULT_VARIANT_NAME}];
			await saveIcon({id: BigInt(image.id), categoryId, name: image.name, variants});
		}
	});
	return {added: stored.length, rejected};
}

export async function addSoverixIconVariants(
	iconId: bigint,
	uploads: ReadonlyArray<SoverixIconUpload>,
	withLock: WithLock,
): Promise<SoverixIconUploadResult & {icon: string}> {
	const findWithRoom = async (count: number) => {
		const icon = await findIcon(iconId);
		if (icon.variants.length + count > SOVERIX_PIXEL_ICON_VARIANTS_MAX) {
			throw guildTagIconLimitError('color variants of an icon', SOVERIX_PIXEL_ICON_VARIANTS_MAX);
		}
		return icon;
	};
	await findWithRoom(uploads.length);
	const {stored, rejected} = await uploadImages(uploads);
	return await withLock(async () => {
		const icon = await findWithRoom(stored.length);
		await saveIcon({...icon, variants: [...icon.variants, ...stored]});
		return {icon: icon.name, added: stored.length, rejected};
	});
}

export async function updateSoverixIcon(iconId: bigint, patch: {name?: string; category_id?: bigint}): Promise<void> {
	const icon = await findIcon(iconId);
	if (patch.category_id !== undefined) await findCategory(patch.category_id);
	await saveIcon({...icon, name: patch.name ?? icon.name, categoryId: patch.category_id ?? icon.categoryId});
}

export async function updateSoverixIconVariant(
	iconId: bigint,
	variantId: bigint,
	patch: {name?: string; make_default?: boolean},
): Promise<void> {
	const icon = await findIcon(iconId);
	const variant = icon.variants.find((entry) => entry.id === variantId.toString());
	if (!variant) throw guildTagIconUnavailableError();
	if (patch.name !== undefined) variant.name = patch.name;
	if (patch.make_default) icon.variants = [variant, ...icon.variants.filter((entry) => entry !== variant)];
	await saveIcon(icon);
}

/** Guilds that used a deleted image get the replacement, so no tag is left with a missing image. */
async function replaceBadges(removed: ReadonlyArray<string>, replacement: SoverixGuildTagBadge): Promise<number> {
	const users = (await tags.listTags()).filter((row) => removed.includes(row.badge));
	for (const row of users) {
		await tags.upsertTag({...row, badge: replacement});
		await enqueueSoverixGuildTagSync({guildId: row.guild_id.toString()});
	}
	return users.length;
}

async function releaseImages(badges: ReadonlyArray<string>): Promise<void> {
	for (const badge of badges) {
		const reference = soverixPixelBadgePath(badge)!;
		await getAssetDeletionQueue().queueDeletion({
			s3Key: assetStorageKey(reference),
			cdnUrl: assetReferenceUrl(reference, Config.endpoints.media),
			reason: 'soverix_guild_tag_icon_deleted',
		});
	}
}

export async function deleteSoverixIcon(iconId: bigint): Promise<{name: string; guilds: number}> {
	const icon = await findIcon(iconId);
	const badges = icon.variants.map((variant) => badgeOf(variant));
	await deleteOneOrMany(SoverixGuildTagIcons.deleteByPk({icon_id: iconId}));
	const guilds = await replaceBadges(badges, FALLBACK_BADGE);
	await releaseImages(badges);
	return {name: icon.name, guilds};
}

/** The last variant cannot go: delete the icon instead. */
export async function deleteSoverixIconVariant(
	iconId: bigint,
	variantId: bigint,
): Promise<{icon: string; name: string; guilds: number}> {
	const icon = await findIcon(iconId);
	const variant = icon.variants.find((entry) => entry.id === variantId.toString());
	const rest = icon.variants.filter((entry) => entry !== variant);
	if (!variant || rest.length === 0) throw guildTagIconUnavailableError();
	await saveIcon({...icon, variants: rest});
	const guilds = await replaceBadges([badgeOf(variant)], badgeOf(rest[0]!));
	await releaseImages([badgeOf(variant)]);
	return {icon: icon.name, name: variant.name, guilds};
}
