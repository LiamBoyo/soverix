// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
	AdminAuditCoverageCase,
	AdminAuditCoverageContext,
} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';
import {createGuildID} from '@app/api/BrandedTypes';
import {createGuild} from '@app/api/guild/tests/GuildTestUtils';
import {soverixGuildTagRepository as tags} from '@app/api/soverix_guild_tags/SoverixGuildTagRepository';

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

const instanceEntry = (action: string, metadata: Record<string, string>) => ({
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
];
