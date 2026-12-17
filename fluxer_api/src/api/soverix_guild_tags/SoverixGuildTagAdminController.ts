// SPDX-License-Identifier: AGPL-3.0-or-later

import {AdminAuditReadActions} from '@app/api/admin/AdminAuditActions';
import {recordAdminRead, recordAdminWrite} from '@app/api/admin/AdminAuditRecorder';
import {createGuildID, type GuildID} from '@app/api/BrandedTypes';
import {requireAdminACL} from '@app/api/middleware/AdminMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {AdminRateLimitConfigs} from '@app/api/rate_limit_configs/AdminRateLimitConfig';
import {
	addSoverixIconVariants,
	createSoverixIconCategory,
	createSoverixIcons,
	deleteSoverixIcon,
	deleteSoverixIconCategory,
	deleteSoverixIconVariant,
	listSoverixGuildTagIcons,
	updateSoverixIcon,
	updateSoverixIconCategory,
	updateSoverixIconVariant,
} from '@app/api/soverix_guild_tags/SoverixGuildTagIcons';
import {soverixGuildTagRepository as tags} from '@app/api/soverix_guild_tags/SoverixGuildTagRepository';
import {SOVERIX_GUILD_TAG_BLOCK_MODES} from '@app/api/soverix_guild_tags/SoverixGuildTagRules';
import {
	assignSoverixGuildTag,
	mapSoverixGuildTagSettings,
	setSoverixGuildTagStaffDisabled,
	setSoverixGuildTagsEnabled,
	takeBackSoverixGuildTag,
} from '@app/api/soverix_guild_tags/SoverixGuildTagService';
import type {SoverixGuildTagRow} from '@app/api/soverix_guild_tags/SoverixGuildTagTables';
import type {HonoApp, HonoEnv} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {AdminACLs} from '@fluxer/constants/src/AdminACLs';
import {
	SOVERIX_GUILD_TAG_BADGES,
	SOVERIX_PIXEL_ICON_MAX_BYTES,
	SOVERIX_PIXEL_ICON_MAX_NAME_LENGTH,
	SOVERIX_PIXEL_ICONS_PER_UPLOAD,
} from '@fluxer/constants/src/SoverixGuildTagConstants';
import {GuildIdParam} from '@fluxer/schema/src/domains/common/CommonParamSchemas';
import {SoverixGuildTagAssignRequest} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';
import {SnowflakeType} from '@fluxer/schema/src/primitives/SchemaPrimitives';
import type {Context} from 'hono';
import {z} from 'zod';

const STAFF_LOCK_ID = createGuildID(0n);
const Phrase = z
	.string()
	.regex(/^[A-Za-z0-9]{1,4}$/)
	.transform((value) => value.toUpperCase());
const BlockRequest = z.object({phrase: Phrase, mode: z.enum(SOVERIX_GUILD_TAG_BLOCK_MODES)});
const EnabledRequest = z.object({enabled: z.boolean()});
const Reason = z.string().trim().max(512).nullish();
const StaffRequest = z.object({disabled: z.boolean(), reason: Reason});
const AssignRequest = SoverixGuildTagAssignRequest.extend({reason: Reason});
const IconName = z.string().trim().min(1).max(SOVERIX_PIXEL_ICON_MAX_NAME_LENGTH);
const IconUploads = z
	.array(
		z.object({
			name: IconName,
			// Base64 is 4/3 of the file, plus the data URL prefix.
			image: z
				.string()
				.min(1)
				.max(Math.ceil(SOVERIX_PIXEL_ICON_MAX_BYTES / 3) * 4 + 64),
		}),
	)
	.min(1)
	.max(SOVERIX_PIXEL_ICONS_PER_UPLOAD);
const CategoryParam = z.object({category_id: SnowflakeType});
const IconParam = z.object({icon_id: SnowflakeType});
const VariantParam = z.object({icon_id: SnowflakeType, variant_id: SnowflakeType});

const mapAdminTag = (row: SoverixGuildTagRow | null) => ({
	...mapSoverixGuildTagSettings(row),
	staff_disabled_by: row?.staff_disabled_by?.toString() ?? null,
	staff_disabled_reason: row?.staff_disabled_reason ?? null,
	staff_granted_tag: row?.staff_granted_tag ?? null,
	available_badges: SOVERIX_GUILD_TAG_BADGES,
});

/** Staff changes run one at a time, so a reserved tag cannot go to two guilds at once. */
function withStaffLock<T>(ctx: Context<HonoEnv>, guildId: GuildID, fn: () => Promise<T>): Promise<T> {
	const guildService = ctx.get('guildService');
	return guildService.withUpdateLock(STAFF_LOCK_ID, () => guildService.withUpdateLock(guildId, fn));
}

const withIconLock =
	(ctx: Context<HonoEnv>) =>
	<T>(fn: () => Promise<T>): Promise<T> =>
		ctx.get('guildService').withUpdateLock(STAFF_LOCK_ID, fn);

const recordIconChange = (
	ctx: Context<HonoEnv>,
	action: string,
	metadata: Record<string, string | number | bigint | boolean | undefined>,
) => recordAdminWrite(ctx, {targetType: 'instance_config', targetId: 0n, action, metadata});

/* No OpenAPI() metadata on purpose, see SoverixGuildTagController. */
export function SoverixGuildTagAdminController(app: HonoApp) {
	app.get(
		'/admin/soverix/guild-tags',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_LOOKUP),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_VIEW),
		async (ctx) => {
			const state = {
				enabled: await tags.isEnabled(),
				blocklist: await tags.listBlocklist(),
				icon_categories: await listSoverixGuildTagIcons(),
			};
			await recordAdminRead(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: AdminAuditReadActions.GET_INSTANCE_CONFIG,
				metadata: {section: 'soverix_guild_tags'},
			});
			return ctx.json(state);
		},
	);
	app.put(
		'/admin/soverix/guild-tags/enabled',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', EnabledRequest),
		async (ctx) => {
			const {enabled} = ctx.req.valid('json');
			await setSoverixGuildTagsEnabled(enabled);
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_set_guild_tags_enabled',
				metadata: {enabled},
			});
			return ctx.json({enabled});
		},
	);
	app.put(
		'/admin/soverix/guild-tags/blocklist',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', BlockRequest),
		async (ctx) => {
			const {phrase, mode} = ctx.req.valid('json');
			await tags.listBlocklist();
			await tags.addBlocked(phrase, mode);
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_block_guild_tag_phrase',
				metadata: {phrase, mode},
			});
			return ctx.json({blocklist: await tags.listBlocklist()});
		},
	);
	app.delete(
		'/admin/soverix/guild-tags/blocklist/:phrase',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('param', z.object({phrase: Phrase})),
		async (ctx) => {
			const {phrase} = ctx.req.valid('param');
			await tags.listBlocklist();
			await tags.removeBlocked(phrase);
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_unblock_guild_tag_phrase',
				metadata: {phrase},
			});
			return ctx.json({blocklist: await tags.listBlocklist()});
		},
	);
	app.get(
		'/admin/soverix/guild-tags/guilds/:guild_id',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_LOOKUP),
		requireAdminACL(AdminACLs.GUILD_LOOKUP),
		Validator('param', GuildIdParam),
		async (ctx) => {
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			const row = await tags.getTag(guildId);
			await recordAdminRead(ctx, {
				targetType: 'guild',
				targetId: BigInt(guildId),
				action: AdminAuditReadActions.GET_GUILD,
				metadata: {section: 'soverix_guild_tag'},
			});
			return ctx.json({...mapAdminTag(row), icon_categories: await listSoverixGuildTagIcons()});
		},
	);
	app.put(
		'/admin/soverix/guild-tags/guilds/:guild_id',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.GUILD_UPDATE_SETTINGS),
		Validator('param', GuildIdParam),
		Validator('json', StaffRequest),
		async (ctx) => {
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			const {disabled, reason} = ctx.req.valid('json');
			const row = await withStaffLock(ctx, guildId, () =>
				setSoverixGuildTagStaffDisabled(guildId, {
					disabled,
					adminUserId: ctx.get('adminUserId'),
					reason: reason || null,
				}),
			);
			await recordAdminWrite(ctx, {
				targetType: 'guild',
				targetId: BigInt(guildId),
				action: disabled ? 'soverix_disable_guild_tag' : 'soverix_restore_guild_tag',
				metadata: {tag: row.tag, reason: reason || null},
			});
			return ctx.json(mapAdminTag(row));
		},
	);
	app.put(
		'/admin/soverix/guild-tags/guilds/:guild_id/tag',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.GUILD_UPDATE_SETTINGS),
		Validator('param', GuildIdParam),
		Validator('json', AssignRequest),
		async (ctx) => {
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			const {reason, ...data} = ctx.req.valid('json');
			const {row, previousTag, reserved} = await withStaffLock(ctx, guildId, () =>
				assignSoverixGuildTag(guildId, ctx.get('adminUserId'), data),
			);
			await recordAdminWrite(ctx, {
				targetType: 'guild',
				targetId: BigInt(guildId),
				action: 'soverix_assign_guild_tag',
				metadata: {...data, reserved, previous_tag: previousTag, reason: reason || null},
			});
			return ctx.json(mapAdminTag(row));
		},
	);
	app.delete(
		'/admin/soverix/guild-tags/guilds/:guild_id/tag',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.GUILD_UPDATE_SETTINGS),
		Validator('param', GuildIdParam),
		async (ctx) => {
			const guildId = createGuildID(ctx.req.valid('param').guild_id);
			const {row, tag} = await withStaffLock(ctx, guildId, () => takeBackSoverixGuildTag(guildId));
			await recordAdminWrite(ctx, {
				targetType: 'guild',
				targetId: BigInt(guildId),
				action: 'soverix_take_back_guild_tag',
				metadata: {tag},
			});
			return ctx.json(mapAdminTag(row));
		},
	);
	registerIconRoutes(app);
}

function registerIconRoutes(app: HonoApp) {
	const writeLimit = RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY);
	const canEdit = requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE);
	app.post(
		'/admin/soverix/guild-tags/icon-categories',
		writeLimit,
		canEdit,
		Validator('json', z.object({name: IconName})),
		async (ctx) => {
			const {name} = ctx.req.valid('json');
			const id = await withIconLock(ctx)(() => createSoverixIconCategory(name));
			await recordIconChange(ctx, 'soverix_create_guild_tag_icon_category', {category_id: id, name});
			return ctx.json({id: id.toString()});
		},
	);
	app.patch(
		'/admin/soverix/guild-tags/icon-categories/:category_id',
		writeLimit,
		canEdit,
		Validator('param', CategoryParam),
		Validator('json', z.object({name: IconName.optional(), move: z.enum(['up', 'down']).optional()})),
		async (ctx) => {
			const {category_id: id} = ctx.req.valid('param');
			const patch = ctx.req.valid('json');
			await withIconLock(ctx)(() => updateSoverixIconCategory(id, patch));
			await recordIconChange(ctx, 'soverix_update_guild_tag_icon_category', {category_id: id, ...patch});
			return ctx.json({id: id.toString()});
		},
	);
	app.delete(
		'/admin/soverix/guild-tags/icon-categories/:category_id',
		writeLimit,
		canEdit,
		Validator('param', CategoryParam),
		async (ctx) => {
			const {category_id: id} = ctx.req.valid('param');
			const name = await withIconLock(ctx)(() => deleteSoverixIconCategory(id));
			await recordIconChange(ctx, 'soverix_delete_guild_tag_icon_category', {category_id: id, name});
			return ctx.json({id: id.toString()});
		},
	);
	app.post(
		'/admin/soverix/guild-tags/icons',
		writeLimit,
		canEdit,
		Validator('json', z.object({category_id: SnowflakeType, icons: IconUploads})),
		async (ctx) => {
			const {category_id: categoryId, icons} = ctx.req.valid('json');
			const result = await createSoverixIcons(categoryId, icons, withIconLock(ctx));
			await recordIconChange(ctx, 'soverix_create_guild_tag_icons', {category_id: categoryId, added: result.added});
			return ctx.json(result);
		},
	);
	app.patch(
		'/admin/soverix/guild-tags/icons/:icon_id',
		writeLimit,
		canEdit,
		Validator('param', IconParam),
		Validator('json', z.object({name: IconName.optional(), category_id: SnowflakeType.optional()})),
		async (ctx) => {
			const {icon_id: id} = ctx.req.valid('param');
			const patch = ctx.req.valid('json');
			await withIconLock(ctx)(() => updateSoverixIcon(id, patch));
			await recordIconChange(ctx, 'soverix_update_guild_tag_icon', {icon_id: id, ...patch});
			return ctx.json({id: id.toString()});
		},
	);
	app.delete(
		'/admin/soverix/guild-tags/icons/:icon_id',
		writeLimit,
		canEdit,
		Validator('param', IconParam),
		async (ctx) => {
			const {icon_id: id} = ctx.req.valid('param');
			const result = await withIconLock(ctx)(() => deleteSoverixIcon(id));
			await recordIconChange(ctx, 'soverix_delete_guild_tag_icon', {icon_id: id, ...result});
			return ctx.json(result);
		},
	);
	app.post(
		'/admin/soverix/guild-tags/icons/:icon_id/variants',
		writeLimit,
		canEdit,
		Validator('param', IconParam),
		Validator('json', z.object({variants: IconUploads})),
		async (ctx) => {
			const {icon_id: id} = ctx.req.valid('param');
			const result = await addSoverixIconVariants(id, ctx.req.valid('json').variants, withIconLock(ctx));
			await recordIconChange(ctx, 'soverix_add_guild_tag_icon_variants', {
				icon_id: id,
				icon: result.icon,
				added: result.added,
			});
			return ctx.json(result);
		},
	);
	app.patch(
		'/admin/soverix/guild-tags/icons/:icon_id/variants/:variant_id',
		writeLimit,
		canEdit,
		Validator('param', VariantParam),
		Validator('json', z.object({name: IconName.optional(), make_default: z.boolean().optional()})),
		async (ctx) => {
			const {icon_id: id, variant_id: variantId} = ctx.req.valid('param');
			const patch = ctx.req.valid('json');
			await withIconLock(ctx)(() => updateSoverixIconVariant(id, variantId, patch));
			await recordIconChange(ctx, 'soverix_update_guild_tag_icon_variant', {
				icon_id: id,
				variant_id: variantId,
				...patch,
			});
			return ctx.json({id: variantId.toString()});
		},
	);
	app.delete(
		'/admin/soverix/guild-tags/icons/:icon_id/variants/:variant_id',
		writeLimit,
		canEdit,
		Validator('param', VariantParam),
		async (ctx) => {
			const {icon_id: id, variant_id: variantId} = ctx.req.valid('param');
			const result = await withIconLock(ctx)(() => deleteSoverixIconVariant(id, variantId));
			await recordIconChange(ctx, 'soverix_delete_guild_tag_icon_variant', {
				icon_id: id,
				variant_id: variantId,
				...result,
			});
			return ctx.json(result);
		},
	);
}
