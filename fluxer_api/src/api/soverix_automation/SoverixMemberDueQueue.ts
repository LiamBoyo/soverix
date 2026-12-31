// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {deleteOneOrMany, fetchMany, upsertOne} from '@app/api/database/CassandraQueryExecution';
import {defineTable} from '@app/api/database/CassandraTableDsl';

/**
 * When to look at a member again. The rows are grouped by time slot, so a tick reads only what is due and never the
 * ones of the next days. Delayed worker jobs are no choice for this: each one would hold a place of its lane until then.
 */
export interface SoverixMemberDueRow {
	/** Seconds since 1970. */
	slot: number;
	guild_id: GuildID;
	user_id: UserID;
}

/** One row for every slot with members in it. The number is the last key column: only so does Postgres filter by it. */
interface SlotRow {
	/** Always SLOTS. */
	kind: string;
	slot: number;
}

const SLOTS = 'slots';
const SLOT_SECONDS = 5;
/** Far away a minute more or less does not matter, and there are fewer slots. */
const FAR_SLOT_SECONDS = 60;
const FAR_MS = 10 * 60_000;
const SLOTS_PER_READ = 20;

function defineTables(prefix: string) {
	return {
		due: defineTable<SoverixMemberDueRow, 'slot' | 'guild_id' | 'user_id', 'slot'>({
			name: `${prefix}_due`,
			columns: ['slot', 'guild_id', 'user_id'],
			primaryKey: ['slot', 'guild_id', 'user_id'],
			partitionKey: ['slot'],
		}),
		slots: defineTable<SlotRow, 'kind' | 'slot', 'kind'>({
			name: `${prefix}_slots`,
			columns: ['kind', 'slot'],
			primaryKey: ['kind', 'slot'],
			partitionKey: ['kind'],
		}),
	};
}

export class SoverixMemberDueQueue {
	private readonly tables: ReturnType<typeof defineTables>;

	/** The tables are `<prefix>_due` and `<prefix>_slots`. */
	constructor(prefix: string) {
		this.tables = defineTables(prefix);
	}

	/** Rounded up, so it is always in the future: the worker can never remove this row without having seen it. */
	async schedule(guildId: GuildID, userId: UserID, dueAt: number): Promise<void> {
		const now = Date.now();
		const step = dueAt - now > FAR_MS ? FAR_SLOT_SECONDS : SLOT_SECONDS;
		const slot = Math.ceil(Math.max(dueAt, now + 1) / 1000 / step) * step;
		// The slot goes in last: closeSlot removes it only when it sees nobody in it after that.
		await upsertOne(this.tables.due.upsertAll({slot, guild_id: guildId, user_id: userId}));
		await this.openSlot(slot);
	}

	async hasDue(): Promise<boolean> {
		return (await this.listDueSlots(1)).length > 0;
	}

	async listDue(limit: number): Promise<Array<SoverixMemberDueRow>> {
		const due: Array<SoverixMemberDueRow> = [];
		for (const slot of await this.listDueSlots(SLOTS_PER_READ)) {
			if (due.length >= limit) break;
			const rows = await this.listSlot(slot, limit - due.length);
			if (rows.length === 0) await this.closeSlot(slot);
			due.push(...rows);
		}
		return due;
	}

	async removeDue(rows: ReadonlyArray<SoverixMemberDueRow>): Promise<void> {
		await Promise.all(rows.map((row) => deleteOneOrMany(this.tables.due.deleteByPk(row))));
		for (const slot of new Set(rows.map((row) => row.slot))) {
			if ((await this.listSlot(slot, 1)).length === 0) await this.closeSlot(slot);
		}
	}

	private async listDueSlots(limit: number): Promise<Array<number>> {
		const {slots} = this.tables;
		const query = slots.select({where: [slots.where.eq('kind'), slots.where.lte('slot')], limit});
		const now = Math.floor(Date.now() / 1000);
		return (await fetchMany<SlotRow>(query.bind({kind: SLOTS, slot: now}))).map(({slot}) => slot);
	}

	private async listSlot(slot: number, limit: number): Promise<Array<SoverixMemberDueRow>> {
		const {due} = this.tables;
		return await fetchMany<SoverixMemberDueRow>(due.select({where: due.where.eq('slot'), limit}).bind({slot}));
	}

	private async openSlot(slot: number): Promise<void> {
		await upsertOne(this.tables.slots.upsertAll({kind: SLOTS, slot}));
	}

	/** Called when the slot looked empty. A very late write puts it back. */
	private async closeSlot(slot: number): Promise<void> {
		await deleteOneOrMany(this.tables.slots.deleteByPk({kind: SLOTS, slot}));
		if ((await this.listSlot(slot, 1)).length > 0) await this.openSlot(slot);
	}
}
