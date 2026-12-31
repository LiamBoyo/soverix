// SPDX-License-Identifier: AGPL-3.0-or-later

import {createUserID, type GuildID, type RoleID, type UserID} from '@app/api/BrandedTypes';
import {deleteOneOrMany, fetchMany, fetchOne, upsertOne} from '@app/api/database/CassandraQueryExecution';
import {defineTable} from '@app/api/database/CassandraTableDsl';
import {
	SoverixAutomationConfig,
	type SoverixAutomationConfigRow,
} from '@app/api/soverix_automation/SoverixAutomationTables';
import {SoverixMemberDueQueue, type SoverixMemberDueRow} from '@app/api/soverix_automation/SoverixMemberDueQueue';

/* Tables of their own, for the reason in SoverixWordFilterRepository. */

export interface SoverixAutoRoleGuildRow {
	guild_id: GuildID;
	enabled: boolean;
	role_ids: ReadonlySet<RoleID> | null;
	delay_minutes: number;
	accept_role_id: RoleID | null;
	updated_by: UserID | null;
	updated_at: Date;
}

const Guilds = defineTable<SoverixAutoRoleGuildRow, 'guild_id'>({
	name: 'soverix_auto_role_guilds',
	columns: ['guild_id', 'enabled', 'role_ids', 'delay_minutes', 'accept_role_id', 'updated_by', 'updated_at'],
	primaryKey: ['guild_id'],
});

/**
 * Whether the roles wait until the member accepted the rules of the onboarding. Apart from the settings: an API without
 * the onboarding writes whole rows there, and would lose it.
 */
interface RulesRow {
	guild_id: GuildID;
	required: boolean;
}

const Rules = defineTable<RulesRow, 'guild_id'>({
	name: 'soverix_auto_role_rules',
	columns: ['guild_id', 'required'],
	primaryKey: ['guild_id'],
});

/**
 * A member who has not got the roles yet. The row has no expiry: it stays until the roles are given or the member is
 * gone, however long that takes.
 */
export interface SoverixAutoRoleMemberRow {
	guild_id: GuildID;
	user_id: UserID;
	/** The membership this is about. A later membership of the same user starts again. */
	joined_at: Date;
	/** Automatic roles that were taken from the member meanwhile. They are not given back. */
	declined_role_ids: ReadonlySet<RoleID> | null;
}

const Members = defineTable<SoverixAutoRoleMemberRow, 'guild_id' | 'user_id', 'guild_id'>({
	name: 'soverix_auto_role_members',
	columns: ['guild_id', 'user_id', 'joined_at', 'declined_role_ids'],
	primaryKey: ['guild_id', 'user_id'],
	partitionKey: ['guild_id'],
});

/** Whoever waits for something that is not a time has no row here. */
export type SoverixAutoRoleDueRow = SoverixMemberDueRow;

const due = new SoverixMemberDueQueue('soverix_auto_role');

export const SOVERIX_AUTO_ROLE_EVERYONE = createUserID(0n);

const SWITCH_KEY = 'auto_role_enabled';
const CLEAR_BATCH = 500;

const FETCH_GUILD = Guilds.select({where: Guilds.where.eq('guild_id'), limit: 1});
const FETCH_RULES = Rules.select({where: Rules.where.eq('guild_id'), limit: 1});
const FETCH_MEMBER = Members.select({where: [Members.where.eq('guild_id'), Members.where.eq('user_id')], limit: 1});
const FETCH_CONFIG = SoverixAutomationConfig.select({where: SoverixAutomationConfig.where.eq('key'), limit: 1});
const listMembers = (limit: number) =>
	Members.select({where: [Members.where.eq('guild_id'), Members.where.gt('user_id')], limit});

export class SoverixAutoRoleRepository {
	async getGuild(guildId: GuildID): Promise<SoverixAutoRoleGuildRow | null> {
		return await fetchOne<SoverixAutoRoleGuildRow>(FETCH_GUILD.bind({guild_id: guildId}));
	}

	async upsertGuild(row: SoverixAutoRoleGuildRow): Promise<void> {
		await upsertOne(Guilds.upsertAll(row));
	}

	async needsRules(guildId: GuildID): Promise<boolean> {
		return (await fetchOne<RulesRow>(FETCH_RULES.bind({guild_id: guildId})))?.required === true;
	}

	async setNeedsRules(guildId: GuildID, required: boolean): Promise<void> {
		await upsertOne(Rules.upsertAll({guild_id: guildId, required}));
	}

	async deleteGuild(guildId: GuildID): Promise<void> {
		await deleteOneOrMany(Rules.deleteByPk({guild_id: guildId}));
		await deleteOneOrMany(Guilds.deleteByPk({guild_id: guildId}));
		for (;;) {
			const rows = await this.listMembers(guildId, SOVERIX_AUTO_ROLE_EVERYONE, CLEAR_BATCH);
			await Promise.all(rows.map((row) => this.deleteMember(guildId, row.user_id)));
			if (rows.length < CLEAR_BATCH) return;
		}
	}

	async getMember(guildId: GuildID, userId: UserID): Promise<SoverixAutoRoleMemberRow | null> {
		return await fetchOne<SoverixAutoRoleMemberRow>(FETCH_MEMBER.bind({guild_id: guildId, user_id: userId}));
	}

	async listMembers(guildId: GuildID, after: UserID, limit: number): Promise<Array<SoverixAutoRoleMemberRow>> {
		return await fetchMany<SoverixAutoRoleMemberRow>(listMembers(limit).bind({guild_id: guildId, user_id: after}));
	}

	async upsertMember(row: SoverixAutoRoleMemberRow): Promise<void> {
		await upsertOne(Members.upsertAll(row));
	}

	async deleteMember(guildId: GuildID, userId: UserID): Promise<void> {
		await deleteOneOrMany(Members.deleteByPk({guild_id: guildId, user_id: userId}));
	}

	async schedule(guildId: GuildID, userId: UserID, dueAt: number): Promise<void> {
		await due.schedule(guildId, userId, dueAt);
	}

	async hasDue(): Promise<boolean> {
		return await due.hasDue();
	}

	async listDue(limit: number): Promise<Array<SoverixAutoRoleDueRow>> {
		return await due.listDue(limit);
	}

	async removeDue(rows: ReadonlyArray<SoverixAutoRoleDueRow>): Promise<void> {
		await due.removeDue(rows);
	}

	/** The switch of the automatic roles alone. The automation switch has to be on too. */
	async isSwitchedOn(): Promise<boolean> {
		return (await fetchOne<SoverixAutomationConfigRow>(FETCH_CONFIG.bind({key: SWITCH_KEY})))?.value === 'true';
	}

	async setSwitchedOn(on: boolean): Promise<void> {
		await upsertOne(SoverixAutomationConfig.upsertAll({key: SWITCH_KEY, value: String(on)}));
	}
}

export const soverixAutoRoleRepository = new SoverixAutoRoleRepository();
