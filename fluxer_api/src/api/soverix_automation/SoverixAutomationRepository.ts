// SPDX-License-Identifier: AGPL-3.0-or-later

import {createUserID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import {deleteOneOrMany, fetchMany, fetchOne, upsertOne} from '@app/api/database/CassandraQueryExecution';
import {
	SoverixAutomationConfig,
	type SoverixAutomationConfigRow,
	type SoverixAutomationGuildRow,
	SoverixAutomationGuilds,
	SoverixAutomationQueue,
	type SoverixAutomationQueueGuildRow,
	SoverixAutomationQueueGuilds,
	type SoverixAutomationQueueRow,
} from '@app/api/soverix_automation/SoverixAutomationTables';

const FETCH_GUILD = SoverixAutomationGuilds.select({where: SoverixAutomationGuilds.where.eq('guild_id'), limit: 1});
const FETCH_CONFIG = SoverixAutomationConfig.select({where: SoverixAutomationConfig.where.eq('key'), limit: 1});
const FETCH_QUEUE_GUILD = SoverixAutomationQueueGuilds.select({
	where: SoverixAutomationQueueGuilds.where.eq('guild_id'),
	limit: 1,
});
const LIST_QUEUE_GUILDS = SoverixAutomationQueueGuilds.select();
const HAS_QUEUE_GUILDS = SoverixAutomationQueueGuilds.select({limit: 1});

const listQueue = (limit: number) =>
	SoverixAutomationQueue.select({where: SoverixAutomationQueue.where.eq('guild_id'), limit});

const ENABLED_KEY = 'enabled';
const SENDER_KEY = 'sender_user_id';
const CLEAR_BATCH = 500;

export class SoverixAutomationRepository {
	async getGuild(guildId: GuildID): Promise<SoverixAutomationGuildRow | null> {
		return await fetchOne<SoverixAutomationGuildRow>(FETCH_GUILD.bind({guild_id: guildId}));
	}

	async upsertGuild(row: SoverixAutomationGuildRow): Promise<void> {
		await upsertOne(SoverixAutomationGuilds.upsertAll(row));
	}

	async deleteGuild(guildId: GuildID): Promise<void> {
		await deleteOneOrMany(SoverixAutomationGuilds.deleteByPk({guild_id: guildId}));
	}

	/** The entry goes in first: the sender removes the guild row only when it sees no entry after that. */
	async enqueue(row: SoverixAutomationQueueRow): Promise<void> {
		await upsertOne(SoverixAutomationQueue.upsertAll(row));
		await this.activateQueue(row.guild_id);
	}

	async listQueue(guildId: GuildID, limit: number): Promise<Array<SoverixAutomationQueueRow>> {
		return await fetchMany<SoverixAutomationQueueRow>(listQueue(limit).bind({guild_id: guildId}));
	}

	async removeFromQueue(row: SoverixAutomationQueueRow): Promise<void> {
		await deleteOneOrMany(SoverixAutomationQueue.deleteByPk({guild_id: row.guild_id, entry_id: row.entry_id}));
	}

	async hasQueues(): Promise<boolean> {
		return (await fetchMany<SoverixAutomationQueueGuildRow>(HAS_QUEUE_GUILDS.bind({}))).length > 0;
	}

	async listQueueGuilds(): Promise<Array<SoverixAutomationQueueGuildRow>> {
		return await fetchMany<SoverixAutomationQueueGuildRow>(LIST_QUEUE_GUILDS.bind({}));
	}

	async markQueueWarned(guildId: GuildID, warnedAt: Date): Promise<void> {
		await upsertOne(SoverixAutomationQueueGuilds.upsertAll({guild_id: guildId, warned_at: warnedAt}));
	}

	/** Called when the queue looked empty. A join at the same moment puts the row back. */
	async deactivateQueue(guildId: GuildID): Promise<void> {
		await deleteOneOrMany(SoverixAutomationQueueGuilds.deleteByPk({guild_id: guildId}));
		if ((await this.listQueue(guildId, 1)).length > 0) await this.activateQueue(guildId);
	}

	async clearQueue(guildId: GuildID): Promise<void> {
		for (;;) {
			const rows = await this.listQueue(guildId, CLEAR_BATCH);
			await Promise.all(rows.map((row) => this.removeFromQueue(row)));
			if (rows.length < CLEAR_BATCH) break;
		}
		await this.deactivateQueue(guildId);
	}

	async isEnabled(): Promise<boolean> {
		return (await fetchOne<SoverixAutomationConfigRow>(FETCH_CONFIG.bind({key: ENABLED_KEY})))?.value === 'true';
	}

	async setEnabled(enabled: boolean): Promise<void> {
		await upsertOne(SoverixAutomationConfig.upsertAll({key: ENABLED_KEY, value: String(enabled)}));
	}

	/** null: the system account of the instance. */
	async getSenderId(): Promise<UserID | null> {
		const row = await fetchOne<SoverixAutomationConfigRow>(FETCH_CONFIG.bind({key: SENDER_KEY}));
		return row?.value ? createUserID(BigInt(row.value)) : null;
	}

	async setSenderId(userId: UserID | null): Promise<void> {
		await upsertOne(SoverixAutomationConfig.upsertAll({key: SENDER_KEY, value: userId?.toString() ?? ''}));
	}

	private async activateQueue(guildId: GuildID): Promise<void> {
		const active = await fetchOne<SoverixAutomationQueueGuildRow>(FETCH_QUEUE_GUILD.bind({guild_id: guildId}));
		if (!active) await upsertOne(SoverixAutomationQueueGuilds.upsertAll({guild_id: guildId, warned_at: null}));
	}
}

export const soverixAutomationRepository = new SoverixAutomationRepository();
