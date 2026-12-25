// SPDX-License-Identifier: AGPL-3.0-or-later

import {createUserID, type GuildID, type RoleID, type UserID} from '@app/api/BrandedTypes';
import {deleteOneOrMany, fetchMany, fetchOne, upsertOne} from '@app/api/database/CassandraQueryExecution';
import {defineTable} from '@app/api/database/CassandraTableDsl';
import {
	SoverixAutomationConfig,
	type SoverixAutomationConfigRow,
} from '@app/api/soverix_automation/SoverixAutomationTables';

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

/**
 * When to look at a member again. Whoever waits for something that is not a time has no row here. The rows are grouped
 * by time slot, so a tick reads only what is due and never the ones of the next days.
 */
export interface SoverixAutoRoleDueRow {
	/** Seconds since 1970. */
	slot: number;
	guild_id: GuildID;
	/** SOVERIX_AUTO_ROLE_EVERYONE: every waiting member of the community. */
	user_id: UserID;
}

const Due = defineTable<SoverixAutoRoleDueRow, 'slot' | 'guild_id' | 'user_id', 'slot'>({
	name: 'soverix_auto_role_due',
	columns: ['slot', 'guild_id', 'user_id'],
	primaryKey: ['slot', 'guild_id', 'user_id'],
	partitionKey: ['slot'],
});

/** One row for every slot with members in it. The number is the last key column: only so does Postgres filter by it. */
interface SlotRow {
	/** Always SLOTS. */
	kind: string;
	slot: number;
}

const Slots = defineTable<SlotRow, 'kind' | 'slot', 'kind'>({
	name: 'soverix_auto_role_slots',
	columns: ['kind', 'slot'],
	primaryKey: ['kind', 'slot'],
	partitionKey: ['kind'],
});

export const SOVERIX_AUTO_ROLE_EVERYONE = createUserID(0n);

const SLOTS = 'slots';
const SLOT_SECONDS = 5;
/** Far away a minute more or less does not matter, and there are fewer slots. */
const FAR_SLOT_SECONDS = 60;
const FAR_MS = 10 * 60_000;
const SLOTS_PER_READ = 20;
const SWITCH_KEY = 'auto_role_enabled';
const CLEAR_BATCH = 500;

const FETCH_GUILD = Guilds.select({where: Guilds.where.eq('guild_id'), limit: 1});
const FETCH_MEMBER = Members.select({where: [Members.where.eq('guild_id'), Members.where.eq('user_id')], limit: 1});
const FETCH_CONFIG = SoverixAutomationConfig.select({where: SoverixAutomationConfig.where.eq('key'), limit: 1});
const listSlot = (limit: number) => Due.select({where: Due.where.eq('slot'), limit});
const listSlots = (limit: number) => Slots.select({where: [Slots.where.eq('kind'), Slots.where.lte('slot')], limit});
const listMembers = (limit: number) =>
	Members.select({where: [Members.where.eq('guild_id'), Members.where.gt('user_id')], limit});

export class SoverixAutoRoleRepository {
	async getGuild(guildId: GuildID): Promise<SoverixAutoRoleGuildRow | null> {
		return await fetchOne<SoverixAutoRoleGuildRow>(FETCH_GUILD.bind({guild_id: guildId}));
	}

	async upsertGuild(row: SoverixAutoRoleGuildRow): Promise<void> {
		await upsertOne(Guilds.upsertAll(row));
	}

	async deleteGuild(guildId: GuildID): Promise<void> {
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

	/** Rounded up, so it is always in the future: the worker can never remove this row without having seen it. */
	async schedule(guildId: GuildID, userId: UserID, dueAt: number): Promise<void> {
		const now = Date.now();
		const step = dueAt - now > FAR_MS ? FAR_SLOT_SECONDS : SLOT_SECONDS;
		const slot = Math.ceil(Math.max(dueAt, now + 1) / 1000 / step) * step;
		// The slot goes in last: closeSlot removes it only when it sees nobody in it after that.
		await upsertOne(Due.upsertAll({slot, guild_id: guildId, user_id: userId}));
		await this.openSlot(slot);
	}

	async hasDue(): Promise<boolean> {
		return (await this.listDueSlots(1)).length > 0;
	}

	async listDue(limit: number): Promise<Array<SoverixAutoRoleDueRow>> {
		const due: Array<SoverixAutoRoleDueRow> = [];
		for (const slot of await this.listDueSlots(SLOTS_PER_READ)) {
			if (due.length >= limit) break;
			const rows = await this.listSlot(slot, limit - due.length);
			if (rows.length === 0) await this.closeSlot(slot);
			due.push(...rows);
		}
		return due;
	}

	async removeDue(rows: ReadonlyArray<SoverixAutoRoleDueRow>): Promise<void> {
		await Promise.all(rows.map((row) => deleteOneOrMany(Due.deleteByPk(row))));
		for (const slot of new Set(rows.map((row) => row.slot))) {
			if ((await this.listSlot(slot, 1)).length === 0) await this.closeSlot(slot);
		}
	}

	/** The switch of the automatic roles alone. The automation switch has to be on too. */
	async isSwitchedOn(): Promise<boolean> {
		return (await fetchOne<SoverixAutomationConfigRow>(FETCH_CONFIG.bind({key: SWITCH_KEY})))?.value === 'true';
	}

	async setSwitchedOn(on: boolean): Promise<void> {
		await upsertOne(SoverixAutomationConfig.upsertAll({key: SWITCH_KEY, value: String(on)}));
	}

	private async listDueSlots(limit: number): Promise<Array<number>> {
		const now = Math.floor(Date.now() / 1000);
		return (await fetchMany<SlotRow>(listSlots(limit).bind({kind: SLOTS, slot: now}))).map(({slot}) => slot);
	}

	private async listSlot(slot: number, limit: number): Promise<Array<SoverixAutoRoleDueRow>> {
		return await fetchMany<SoverixAutoRoleDueRow>(listSlot(limit).bind({slot}));
	}

	private async openSlot(slot: number): Promise<void> {
		await upsertOne(Slots.upsertAll({kind: SLOTS, slot}));
	}

	/** Called when the slot looked empty. A very late write puts it back. */
	private async closeSlot(slot: number): Promise<void> {
		await deleteOneOrMany(Slots.deleteByPk({kind: SLOTS, slot}));
		if ((await this.listSlot(slot, 1)).length > 0) await this.openSlot(slot);
	}
}

export const soverixAutoRoleRepository = new SoverixAutoRoleRepository();
