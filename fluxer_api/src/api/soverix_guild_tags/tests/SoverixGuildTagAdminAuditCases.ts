// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
	AdminAuditCoverageCase,
	AdminAuditCoverageContext,
} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';
import {createGuildID} from '@app/api/BrandedTypes';
import {getPngDataUrl} from '@app/api/emoji/tests/EmojiTestUtils';
import {createGuild} from '@app/api/guild/tests/GuildTestUtils';
import {
	addSoverixIconVariants,
	createSoverixIconCategory,
	createSoverixIcons,
	listSoverixGuildTagIcons,
} from '@app/api/soverix_guild_tags/SoverixGuildTagIcons';
import {soverixGuildTagRepository as tags} from '@app/api/soverix_guild_tags/SoverixGuildTagRepository';
import {expect} from 'vitest';

const BASE = '/admin/soverix/guild-tags';

async function createTaggedGuild(
	{harness, admin}: AdminAuditCoverageContext,
	grantedTag: string | null = null,
): Promise<string> {
	const guild = await createGuild(harness, admin.token, 'Tagged');
	await tags.upsertTag({
		guild_id: createGuildID(BigInt(guild.id)),
		tag: 'AUD',
		badge: 'star',
		color: 1,
		enabled: true,
		changed_at: null,
		updated_at: new Date(),
		updated_by: null,
		staff_disabled_at: null,
		staff_disabled_by: null,
		staff_disabled_reason: null,
		staff_granted_tag: grantedTag,
	});
	return guild.id;
}

const IMAGE = {name: 'Iron Sword', image: getPngDataUrl()};

async function createIcon(): Promise<{categoryId: string; iconId: string; variantId: string}> {
	const categoryId = await createSoverixIconCategory('Gaming');
	await createSoverixIcons(categoryId, [IMAGE], (fn) => fn());
	const iconId = (await listSoverixGuildTagIcons())[0]!.icons[0]!.id;
	await addSoverixIconVariants(BigInt(iconId), [{...IMAGE, name: 'Red'}], (fn) => fn());
	const icon = (await listSoverixGuildTagIcons())[0]!.icons[0]!;
	return {categoryId: categoryId.toString(), iconId, variantId: icon.variants[1]!.id};
}

const instanceEntry = (action: string, metadata: Record<string, unknown>) => ({
	action,
	targetType: 'instance_config',
	targetId: '0',
	metadata,
});

export const SoverixGuildTagAdminAuditCases: ReadonlyArray<AdminAuditCoverageCase> = [
	{
		method: 'GET',
		route: BASE,
		async prepare() {
			return {
				request: {path: BASE},
				expected: instanceEntry('get_instance_config', {section: 'soverix_guild_tags'}),
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/enabled`,
		async prepare() {
			return {
				request: {path: `${BASE}/enabled`, body: {enabled: true}},
				expected: instanceEntry('soverix_set_guild_tags_enabled', {enabled: 'true'}),
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/blocklist`,
		async prepare() {
			return {
				request: {path: `${BASE}/blocklist`, body: {phrase: 'bad', mode: 'contains'}},
				expected: instanceEntry('soverix_block_guild_tag_phrase', {phrase: 'BAD', mode: 'contains'}),
			};
		},
	},
	{
		method: 'DELETE',
		route: `${BASE}/blocklist/:phrase`,
		async prepare() {
			return {
				request: {path: `${BASE}/blocklist/DEV`},
				expected: instanceEntry('soverix_unblock_guild_tag_phrase', {phrase: 'DEV'}),
			};
		},
	},
	{
		method: 'GET',
		route: `${BASE}/guilds/:guild_id`,
		async prepare(context) {
			const guildId = await createTaggedGuild(context);
			return {
				request: {path: `${BASE}/guilds/${guildId}`},
				expected: {
					action: 'get_guild',
					targetType: 'guild',
					targetId: guildId,
					metadata: {section: 'soverix_guild_tag'},
				},
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/guilds/:guild_id`,
		async prepare(context) {
			const guildId = await createTaggedGuild(context);
			return {
				request: {path: `${BASE}/guilds/${guildId}`, body: {disabled: true, reason: 'rude'}},
				expected: {
					action: 'soverix_disable_guild_tag',
					targetType: 'guild',
					targetId: guildId,
					metadata: {tag: 'AUD', reason: 'rude'},
				},
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/guilds/:guild_id/tag`,
		async prepare(context) {
			const guildId = await createTaggedGuild(context);
			return {
				request: {
					path: `${BASE}/guilds/${guildId}/tag`,
					body: {tag: 'svrx', badge: 'crown', color: 5, reason: 'official'},
				},
				expected: {
					action: 'soverix_assign_guild_tag',
					targetType: 'guild',
					targetId: guildId,
					metadata: {
						tag: 'SVRX',
						badge: 'crown',
						color: '5',
						reserved: 'true',
						previous_tag: 'AUD',
						reason: 'official',
					},
				},
			};
		},
	},
	{
		method: 'DELETE',
		route: `${BASE}/guilds/:guild_id/tag`,
		async prepare(context) {
			const guildId = await createTaggedGuild(context, 'AUD');
			return {
				request: {path: `${BASE}/guilds/${guildId}/tag`},
				expected: {
					action: 'soverix_take_back_guild_tag',
					targetType: 'guild',
					targetId: guildId,
					metadata: {tag: 'AUD'},
				},
			};
		},
	},
	{
		method: 'POST',
		route: `${BASE}/icon-categories`,
		async prepare() {
			return {
				request: {path: `${BASE}/icon-categories`, body: {name: ' Party '}},
				expected: instanceEntry('soverix_create_guild_tag_icon_category', {
					category_id: expect.stringMatching(/^\d+$/),
					name: 'Party',
				}),
			};
		},
	},
	{
		method: 'PATCH',
		route: `${BASE}/icon-categories/:category_id`,
		async prepare() {
			const {categoryId} = await createIcon();
			return {
				request: {path: `${BASE}/icon-categories/${categoryId}`, body: {name: 'Games'}},
				expected: instanceEntry('soverix_update_guild_tag_icon_category', {category_id: categoryId, name: 'Games'}),
			};
		},
	},
	{
		method: 'DELETE',
		route: `${BASE}/icon-categories/:category_id`,
		async prepare() {
			const id = (await createSoverixIconCategory('Empty')).toString();
			return {
				request: {path: `${BASE}/icon-categories/${id}`},
				expected: instanceEntry('soverix_delete_guild_tag_icon_category', {category_id: id, name: 'Empty'}),
			};
		},
	},
	{
		method: 'POST',
		route: `${BASE}/icons`,
		async prepare() {
			const id = (await createSoverixIconCategory('Gaming')).toString();
			return {
				request: {path: `${BASE}/icons`, body: {category_id: id, icons: [IMAGE]}},
				expected: instanceEntry('soverix_create_guild_tag_icons', {category_id: id, added: '1'}),
			};
		},
	},
	{
		method: 'PATCH',
		route: `${BASE}/icons/:icon_id`,
		async prepare() {
			const {iconId} = await createIcon();
			return {
				request: {path: `${BASE}/icons/${iconId}`, body: {name: 'Steel Sword'}},
				expected: instanceEntry('soverix_update_guild_tag_icon', {icon_id: iconId, name: 'Steel Sword'}),
			};
		},
	},
	{
		method: 'DELETE',
		route: `${BASE}/icons/:icon_id`,
		async prepare() {
			const {iconId} = await createIcon();
			return {
				request: {path: `${BASE}/icons/${iconId}`},
				expected: instanceEntry('soverix_delete_guild_tag_icon', {icon_id: iconId, name: 'Iron Sword', guilds: '0'}),
			};
		},
	},
	{
		method: 'POST',
		route: `${BASE}/icons/:icon_id/variants`,
		async prepare() {
			const {iconId} = await createIcon();
			return {
				request: {path: `${BASE}/icons/${iconId}/variants`, body: {variants: [{...IMAGE, name: 'Blue'}]}},
				expected: instanceEntry('soverix_add_guild_tag_icon_variants', {
					icon_id: iconId,
					icon: 'Iron Sword',
					added: '1',
				}),
			};
		},
	},
	{
		method: 'PATCH',
		route: `${BASE}/icons/:icon_id/variants/:variant_id`,
		async prepare() {
			const {iconId, variantId} = await createIcon();
			return {
				request: {path: `${BASE}/icons/${iconId}/variants/${variantId}`, body: {make_default: true}},
				expected: instanceEntry('soverix_update_guild_tag_icon_variant', {
					icon_id: iconId,
					variant_id: variantId,
					make_default: 'true',
				}),
			};
		},
	},
	{
		method: 'DELETE',
		route: `${BASE}/icons/:icon_id/variants/:variant_id`,
		async prepare() {
			const {iconId, variantId} = await createIcon();
			return {
				request: {path: `${BASE}/icons/${iconId}/variants/${variantId}`},
				expected: instanceEntry('soverix_delete_guild_tag_icon_variant', {
					icon_id: iconId,
					variant_id: variantId,
					icon: 'Iron Sword',
					name: 'Red',
					guilds: '0',
				}),
			};
		},
	},
];
