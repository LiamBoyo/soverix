// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {deleteOneOrMany, fetchMany, fetchOne, upsertOne} from '@app/api/database/CassandraQueryExecution';
import {
	SOVERIX_GUILD_TAG_RESERVED,
	type SoverixGuildTagBlockEntry,
	type SoverixGuildTagBlockMode,
} from '@app/api/soverix_guild_tags/SoverixGuildTagRules';
import {
	SoverixGuildTagBlocklist,
	type SoverixGuildTagBlocklistRow,
	SoverixGuildTagConfig,
	type SoverixGuildTagConfigRow,
	type SoverixGuildTagRow,
	type SoverixGuildTagSelectionRow,
	SoverixGuildTagSelections,
	SoverixGuildTags,
	type SoverixGuildTagWearerRow,
	SoverixGuildTagWearers,
} from '@app/api/soverix_guild_tags/SoverixGuildTagTables';

const FETCH_TAG = SoverixGuildTags.select({where: SoverixGuildTags.where.eq('guild_id'), limit: 1});
const FETCH_TAGS = SoverixGuildTags.select({where: SoverixGuildTags.where.in('guild_id', 'guild_ids')});
const LIST_TAGS = SoverixGuildTags.select();
const FETCH_SELECTION = SoverixGuildTagSelections.select({
	where: SoverixGuildTagSelections.where.eq('user_id'),
	limit: 1,
});
const LIST_BLOCKLIST = SoverixGuildTagBlocklist.select();
const FETCH_CONFIG = SoverixGuildTagConfig.select({where: SoverixGuildTagConfig.where.eq('key'), limit: 1});

const listWearersFirst = (limit: number) =>
	SoverixGuildTagWearers.select({where: SoverixGuildTagWearers.where.eq('guild_id'), limit});
const listWearersAfter = (limit: number) =>
	SoverixGuildTagWearers.select({
		where: [SoverixGuildTagWearers.where.eq('guild_id'), SoverixGuildTagWearers.where.gt('user_id')],
		limit,
	});

const ENABLED_KEY = 'enabled';
const BLOCKLIST_SEED_KEY = 'blocklist_seed';
const GUILD_IDS_PER_QUERY = 100;

export class SoverixGuildTagRepository {
	async getTag(guildId: GuildID): Promise<SoverixGuildTagRow | null> {
		return await fetchOne<SoverixGuildTagRow>(FETCH_TAG.bind({guild_id: guildId}));
	}

	async getTags(guildIds: ReadonlyArray<GuildID>): Promise<Array<SoverixGuildTagRow>> {
		const rows: Array<SoverixGuildTagRow> = [];
		for (let index = 0; index < guildIds.length; index += GUILD_IDS_PER_QUERY) {
			const ids = guildIds.slice(index, index + GUILD_IDS_PER_QUERY);
			rows.push(...(await fetchMany<SoverixGuildTagRow>(FETCH_TAGS.bind({guild_ids: ids}))));
		}
		return rows;
	}

	async listTaggedGuildIds(): Promise<Array<GuildID>> {
		return (await fetchMany<SoverixGuildTagRow>(LIST_TAGS.bind({}))).map((row) => row.guild_id);
	}

	async upsertTag(row: SoverixGuildTagRow): Promise<void> {
		await upsertOne(SoverixGuildTags.upsertAll(row));
	}

	async deleteTag(guildId: GuildID): Promise<void> {
		await deleteOneOrMany(SoverixGuildTags.deleteByPk({guild_id: guildId}));
	}

	async getSelection(userId: UserID): Promise<SoverixGuildTagSelectionRow | null> {
		return await fetchOne<SoverixGuildTagSelectionRow>(FETCH_SELECTION.bind({user_id: userId}));
	}

	async select(userId: UserID, guildId: GuildID): Promise<void> {
		const previous = await this.getSelection(userId);
		await upsertOne(SoverixGuildTagWearers.upsertAll({guild_id: guildId, user_id: userId}));
		await upsertOne(SoverixGuildTagSelections.upsertAll({user_id: userId, guild_id: guildId, selected_at: new Date()}));
		if (previous && previous.guild_id !== guildId) await this.removeWearer(previous.guild_id, userId);
	}

	async clearSelection(userId: UserID, guildId: GuildID): Promise<void> {
		if ((await this.getSelection(userId))?.guild_id === guildId) {
			await deleteOneOrMany(SoverixGuildTagSelections.deleteByPk({user_id: userId}));
		}
		await this.removeWearer(guildId, userId);
	}

	async removeWearer(guildId: GuildID, userId: UserID): Promise<void> {
		await deleteOneOrMany(SoverixGuildTagWearers.deleteByPk({guild_id: guildId, user_id: userId}));
	}

	async listWearers(guildId: GuildID, limit: number, after: UserID | null): Promise<Array<UserID>> {
		const query =
			after === null
				? listWearersFirst(limit).bind({guild_id: guildId})
				: listWearersAfter(limit).bind({guild_id: guildId, user_id: after});
		return (await fetchMany<SoverixGuildTagWearerRow>(query)).map((row) => row.user_id);
	}

	async listBlocklist(): Promise<Array<SoverixGuildTagBlockEntry>> {
		if ((await this.getConfig(BLOCKLIST_SEED_KEY)) === null) {
			for (const phrase of SOVERIX_GUILD_TAG_RESERVED) await this.addBlocked(phrase, 'exact');
			await this.setConfig(BLOCKLIST_SEED_KEY, '1');
		}
		const rows = await fetchMany<SoverixGuildTagBlocklistRow>(LIST_BLOCKLIST.bind({}));
		return rows
			.map(
				(row): SoverixGuildTagBlockEntry => ({
					phrase: row.phrase,
					mode: row.mode === 'contains' ? 'contains' : 'exact',
				}),
			)
			.sort((a, b) => a.phrase.localeCompare(b.phrase));
	}

	async addBlocked(phrase: string, mode: SoverixGuildTagBlockMode): Promise<void> {
		await upsertOne(SoverixGuildTagBlocklist.upsertAll({phrase, mode}));
	}

	async removeBlocked(phrase: string): Promise<void> {
		await deleteOneOrMany(SoverixGuildTagBlocklist.deleteByPk({phrase}));
	}

	async isEnabled(): Promise<boolean> {
		return (await this.getConfig(ENABLED_KEY)) === 'true';
	}

	async setEnabled(enabled: boolean): Promise<void> {
		await this.setConfig(ENABLED_KEY, String(enabled));
	}

	private async getConfig(key: string): Promise<string | null> {
		return (await fetchOne<SoverixGuildTagConfigRow>(FETCH_CONFIG.bind({key})))?.value ?? null;
	}

	private async setConfig(key: string, value: string): Promise<void> {
		await upsertOne(SoverixGuildTagConfig.upsertAll({key, value}));
	}
}

export const soverixGuildTagRepository = new SoverixGuildTagRepository();
