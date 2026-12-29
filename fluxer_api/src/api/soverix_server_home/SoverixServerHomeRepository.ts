// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, RoleID, UserID} from '@app/api/BrandedTypes';
import {deleteOneOrMany, fetchMany, fetchOne, upsertOne} from '@app/api/database/CassandraQueryExecution';
import {defineTable} from '@app/api/database/CassandraTableDsl';

/* Soverix tables live here and not in Tables.ts, see SoverixGuildTagTables. */

export interface SoverixHomeRow {
	guild_id: GuildID;
	enabled: boolean;
	open_on_join: boolean;
	/** null: everybody. */
	base_role_id: RoleID | null;
	/** JSON, see SoverixServerHomeBlocks. */
	blocks: string;
	updated_by: UserID | null;
	updated_at: Date;
}

const Homes = defineTable<SoverixHomeRow, 'guild_id'>({
	name: 'soverix_server_home',
	columns: ['guild_id', 'enabled', 'open_on_join', 'base_role_id', 'blocks', 'updated_by', 'updated_at'],
	primaryKey: ['guild_id'],
});

/** Apart from the settings: an API without covers writes whole rows there, and would lose track of the image. */
export interface SoverixHomeCoverRow {
	guild_id: GuildID;
	/** Every upload gets a new id, see SoverixServerHomeCover. */
	cover_id: bigint;
	hash: string;
	uploaded_at: Date;
}

const HomeCovers = defineTable<SoverixHomeCoverRow, 'guild_id'>({
	name: 'soverix_server_home_covers',
	columns: ['guild_id', 'cover_id', 'hash', 'uploaded_at'],
	primaryKey: ['guild_id'],
});

/** Whether a user may be named on home pages. Without a row they may. */
export interface SoverixHomePersonRow {
	user_id: UserID;
	shown: boolean;
	updated_at: Date;
}

const HomePeople = defineTable<SoverixHomePersonRow, 'user_id'>({
	name: 'soverix_server_home_people',
	columns: ['user_id', 'shown', 'updated_at'],
	primaryKey: ['user_id'],
});

/** Somebody took themselves out of the team of a community, which cannot add them again until they allow it. */
export interface SoverixHomeLeftTeamRow {
	user_id: UserID;
	guild_id: GuildID;
	/** At that time, for when the user is no member any more. */
	guild_name: string;
	left_at: Date;
}

const HomeLeftTeams = defineTable<SoverixHomeLeftTeamRow, 'user_id' | 'guild_id', 'user_id'>({
	name: 'soverix_server_home_left_teams',
	columns: ['user_id', 'guild_id', 'guild_name', 'left_at'],
	primaryKey: ['user_id', 'guild_id'],
	partitionKey: ['user_id'],
});

interface ConfigRow {
	key: string;
	value: string;
}

const HomeConfig = defineTable<ConfigRow, 'key'>({
	name: 'soverix_server_home_config',
	columns: ['key', 'value'],
	primaryKey: ['key'],
});

const ENABLED_KEY = 'enabled';
const FETCH_HOME = Homes.select({where: Homes.where.eq('guild_id'), limit: 1});
const FETCH_COVER = HomeCovers.select({where: HomeCovers.where.eq('guild_id'), limit: 1});
const LIST_COVERS = HomeCovers.select();
const FETCH_PERSON = HomePeople.select({where: HomePeople.where.eq('user_id'), limit: 1});
const FETCH_LEFT_TEAM = HomeLeftTeams.select({
	where: [HomeLeftTeams.where.eq('user_id'), HomeLeftTeams.where.eq('guild_id')],
	limit: 1,
});
const LIST_LEFT_TEAMS = HomeLeftTeams.select({where: HomeLeftTeams.where.eq('user_id')});
const FETCH_CONFIG = HomeConfig.select({where: HomeConfig.where.eq('key'), limit: 1});

export class SoverixServerHomeRepository {
	async get(guildId: GuildID): Promise<SoverixHomeRow | null> {
		return await fetchOne<SoverixHomeRow>(FETCH_HOME.bind({guild_id: guildId}));
	}

	async upsert(row: SoverixHomeRow): Promise<void> {
		await upsertOne(Homes.upsertAll(row));
	}

	async delete(guildId: GuildID): Promise<void> {
		await deleteOneOrMany(Homes.deleteByPk({guild_id: guildId}));
	}

	async getCover(guildId: GuildID): Promise<SoverixHomeCoverRow | null> {
		return await fetchOne<SoverixHomeCoverRow>(FETCH_COVER.bind({guild_id: guildId}));
	}

	async listCovers(): Promise<Array<SoverixHomeCoverRow>> {
		return await fetchMany<SoverixHomeCoverRow>(LIST_COVERS.bind({}));
	}

	async upsertCover(row: SoverixHomeCoverRow): Promise<void> {
		await upsertOne(HomeCovers.upsertAll(row));
	}

	async deleteCover(guildId: GuildID): Promise<void> {
		await deleteOneOrMany(HomeCovers.deleteByPk({guild_id: guildId}));
	}

	async getPerson(userId: UserID): Promise<SoverixHomePersonRow | null> {
		return await fetchOne<SoverixHomePersonRow>(FETCH_PERSON.bind({user_id: userId}));
	}

	async upsertPerson(row: SoverixHomePersonRow): Promise<void> {
		await upsertOne(HomePeople.upsertAll(row));
	}

	async deletePerson(userId: UserID): Promise<void> {
		await deleteOneOrMany(HomePeople.deleteByPk({user_id: userId}));
	}

	async hasLeftTeam(userId: UserID, guildId: GuildID): Promise<boolean> {
		return (await fetchOne(FETCH_LEFT_TEAM.bind({user_id: userId, guild_id: guildId}))) !== null;
	}

	async listLeftTeams(userId: UserID): Promise<Array<SoverixHomeLeftTeamRow>> {
		return await fetchMany<SoverixHomeLeftTeamRow>(LIST_LEFT_TEAMS.bind({user_id: userId}));
	}

	async addLeftTeam(row: SoverixHomeLeftTeamRow): Promise<void> {
		await upsertOne(HomeLeftTeams.upsertAll(row));
	}

	async deleteLeftTeam(userId: UserID, guildId: GuildID): Promise<void> {
		await deleteOneOrMany(HomeLeftTeams.deleteByPk({user_id: userId, guild_id: guildId}));
	}

	async deleteLeftTeams(userId: UserID): Promise<void> {
		await deleteOneOrMany(HomeLeftTeams.deletePartition({user_id: userId}));
	}

	async isEnabled(): Promise<boolean> {
		return (await fetchOne<ConfigRow>(FETCH_CONFIG.bind({key: ENABLED_KEY})))?.value === 'true';
	}

	async setEnabled(enabled: boolean): Promise<void> {
		await upsertOne(HomeConfig.upsertAll({key: ENABLED_KEY, value: String(enabled)}));
	}
}

export const soverixServerHomeRepository = new SoverixServerHomeRepository();
