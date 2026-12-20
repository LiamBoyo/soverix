// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {deleteOneOrMany, fetchMany, fetchOne, upsertOne} from '@app/api/database/CassandraQueryExecution';
import {
	SOVERIX_LEVEL_DAILY_TTL_SECONDS,
	type SoverixLevelAdjustmentRow,
	SoverixLevelAdjustments,
	SoverixLevelConfig,
	type SoverixLevelConfigRow,
	SoverixLevelDaily,
	type SoverixLevelDailyRow,
	SoverixLevelGuildHumans,
	type SoverixLevelGuildHumansRow,
	type SoverixLevelRow,
	SoverixLevels,
} from '@app/api/soverix_levels/SoverixLevelTables';

const FETCH_LEVEL = SoverixLevels.select({where: SoverixLevels.where.eq('user_id'), limit: 1});
const LIST_LEVELS = SoverixLevels.select();
const FETCH_DAILY = SoverixLevelDaily.select({
	where: [SoverixLevelDaily.where.eq('user_id'), SoverixLevelDaily.where.eq('day')],
	limit: 1,
});
const LIST_DAILY = SoverixLevelDaily.select({where: SoverixLevelDaily.where.eq('user_id')});
const LIST_ADJUSTMENTS = SoverixLevelAdjustments.select({where: SoverixLevelAdjustments.where.eq('user_id')});
const FETCH_CONFIG = SoverixLevelConfig.select({where: SoverixLevelConfig.where.eq('key'), limit: 1});
const FETCH_GUILD_HUMANS = SoverixLevelGuildHumans.select({
	where: SoverixLevelGuildHumans.where.eq('guild_id'),
	limit: 1,
});

export class SoverixLevelRepository {
	async getLevel(userId: UserID): Promise<SoverixLevelRow | null> {
		return await fetchOne<SoverixLevelRow>(FETCH_LEVEL.bind({user_id: userId}));
	}

	async upsertLevel(row: SoverixLevelRow): Promise<void> {
		await upsertOne(SoverixLevels.upsertAll(row));
	}

	/** Full scan, for the admin "rebuild leaderboard" only. */
	async listLevels(): Promise<Array<SoverixLevelRow>> {
		return await fetchMany<SoverixLevelRow>(LIST_LEVELS.bind({}));
	}

	async getDaily(userId: UserID, day: string): Promise<SoverixLevelDailyRow | null> {
		return await fetchOne<SoverixLevelDailyRow>(FETCH_DAILY.bind({user_id: userId, day}));
	}

	async upsertDaily(row: SoverixLevelDailyRow): Promise<void> {
		await upsertOne(SoverixLevelDaily.upsertAllWithTtl(row, SOVERIX_LEVEL_DAILY_TTL_SECONDS));
	}

	async listDaily(userId: UserID): Promise<Array<SoverixLevelDailyRow>> {
		const rows = await fetchMany<SoverixLevelDailyRow>(LIST_DAILY.bind({user_id: userId}));
		return rows.sort((a, b) => b.day.localeCompare(a.day));
	}

	async addAdjustment(row: SoverixLevelAdjustmentRow): Promise<void> {
		await upsertOne(SoverixLevelAdjustments.upsertAll(row));
	}

	async listAdjustments(userId: UserID): Promise<Array<SoverixLevelAdjustmentRow>> {
		const rows = await fetchMany<SoverixLevelAdjustmentRow>(LIST_ADJUSTMENTS.bind({user_id: userId}));
		return rows.sort((a, b) => b.adjustment_id.localeCompare(a.adjustment_id));
	}

	/** Account deletion (GDPR). */
	async deleteUser(userId: UserID): Promise<void> {
		await deleteOneOrMany(SoverixLevels.deleteByPk({user_id: userId}));
		await deleteOneOrMany(SoverixLevelDaily.deletePartition({user_id: userId}));
		await deleteOneOrMany(SoverixLevelAdjustments.deletePartition({user_id: userId}));
	}

	async getConfig(key: string): Promise<string | null> {
		return (await fetchOne<SoverixLevelConfigRow>(FETCH_CONFIG.bind({key})))?.value ?? null;
	}

	async setConfig(key: string, value: string): Promise<void> {
		await upsertOne(SoverixLevelConfig.upsertAll({key, value}));
	}

	async getGuildHumans(guildId: GuildID): Promise<SoverixLevelGuildHumansRow | null> {
		return await fetchOne<SoverixLevelGuildHumansRow>(FETCH_GUILD_HUMANS.bind({guild_id: guildId}));
	}

	async setGuildHumans(row: SoverixLevelGuildHumansRow): Promise<void> {
		await upsertOne(SoverixLevelGuildHumans.upsertAll(row));
	}

	async deleteGuildHumans(guildId: GuildID): Promise<void> {
		await deleteOneOrMany(SoverixLevelGuildHumans.deleteByPk({guild_id: guildId}));
	}
}

export const soverixLevelRepository = new SoverixLevelRepository();
