// SPDX-License-Identifier: AGPL-3.0-or-later

import {type ChannelID, createUserID, type GuildID, type MessageID, type UserID} from '@app/api/BrandedTypes';
import {deleteOneOrMany, fetchMany, fetchOne, upsertOne} from '@app/api/database/CassandraQueryExecution';
import {defineTable} from '@app/api/database/CassandraTableDsl';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {
	SoverixAutomationConfig,
	type SoverixAutomationConfigRow,
} from '@app/api/soverix_automation/SoverixAutomationTables';
import {
	SOVERIX_CASE_DEFAULT_RETENTION_DAYS,
	type SoverixCaseKind,
	type SoverixCaseNotice,
	type SoverixCaseSource,
} from '@fluxer/constants/src/SoverixCaseConstants';
import {DELETED_USER_ID} from '@fluxer/constants/src/UserConstants';
import type {SoverixCaseQuote, SoverixCaseSettings} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';

/* A case belongs to one community. Everything here takes the guild, so nothing can read across communities. */
export interface SoverixCaseRow {
	guild_id: GuildID;
	/** 1, 2, 3… in every community. */
	case_number: number;
	kind: SoverixCaseKind;
	source: SoverixCaseSource;
	user_id: UserID;
	/** null: automatic. DELETED_USER_ID: the account is gone. The same goes for the other two people. */
	actor_id: UserID | null;
	rule: string | null;
	channel_id: ChannelID | null;
	text: string | null;
	amount: number | null;
	until: Date | null;
	counts: boolean;
	/** The id of the warning in Valkey, see addSoverixWarning. */
	warning_id: string | null;
	/** Missing in a case from before there was one. */
	notice?: SoverixCaseNotice | null;
	/** The message that the warning is about, in `channel_id`. Missing in an older case, like the quote. */
	message_id?: MessageID | null;
	/** SoverixCaseQuote as JSON. Read it with soverixCaseQuote. */
	quote?: string | null;
	created_at: Date;
	edited_by: UserID | null;
	edited_at: Date | null;
	voided_by: UserID | null;
	voided_at: Date | null;
}

const Cases = defineTable<SoverixCaseRow, 'guild_id' | 'case_number', 'guild_id'>({
	name: 'soverix_cases',
	columns: [
		'guild_id',
		'case_number',
		'kind',
		'source',
		'user_id',
		'actor_id',
		'rule',
		'channel_id',
		'text',
		'amount',
		'until',
		'counts',
		'warning_id',
		'notice',
		'message_id',
		'quote',
		'created_at',
		'edited_by',
		'edited_at',
		'voided_by',
		'voided_at',
	],
	primaryKey: ['guild_id', 'case_number'],
	partitionKey: ['guild_id'],
});

/** member: the case is about them. actor: they did it. editor: they only edited or voided it. */
type CaseRole = 'member' | 'actor' | 'editor';

/** Who is in which case: for the history of a member, the filter by moderator, and the deletion of an account. */
export interface SoverixCaseUserRow {
	user_id: UserID;
	role: CaseRole;
	guild_id: GuildID;
	case_number: number;
	kind: SoverixCaseKind;
	created_at: Date;
	voided: boolean;
}

const CaseUsers = defineTable<SoverixCaseUserRow, 'user_id' | 'role' | 'guild_id' | 'case_number', 'user_id'>({
	name: 'soverix_case_users',
	columns: ['user_id', 'role', 'guild_id', 'case_number', 'kind', 'created_at', 'voided'],
	primaryKey: ['user_id', 'role', 'guild_id', 'case_number'],
	partitionKey: ['user_id'],
});

export interface SoverixCaseGuildRow {
	guild_id: GuildID;
	enabled: boolean;
	/** SoverixCaseSettings without `enabled`, as JSON. */
	settings: string;
	/** The community is gone: the worker deletes its cases, then this row. */
	deleted: boolean;
	updated_by: UserID | null;
	updated_at: Date;
}

const Guilds = defineTable<SoverixCaseGuildRow, 'guild_id'>({
	name: 'soverix_case_guilds',
	columns: ['guild_id', 'enabled', 'settings', 'deleted', 'updated_by', 'updated_at'],
	primaryKey: ['guild_id'],
});

const SWITCH_KEY = 'case_log_enabled';
const NUMBER_ATTEMPTS = 5;
const WRITE_CHUNK = 50;

const FETCH_GUILD = Guilds.select({where: Guilds.where.eq('guild_id'), limit: 1});
const LIST_GUILDS = Guilds.select();
const FETCH_CONFIG = SoverixAutomationConfig.select({where: SoverixAutomationConfig.where.eq('key'), limit: 1});
const FETCH_CASE = Cases.select({where: [Cases.where.eq('guild_id'), Cases.where.eq('case_number')], limit: 1});
const LIST_USER_CASES = CaseUsers.select({where: [CaseUsers.where.eq('user_id'), CaseUsers.where.eq('role')]});
const newestFirst = (limit: number) =>
	Cases.select({
		where: [Cases.where.eq('guild_id'), Cases.where.lt('case_number')],
		orderBy: {col: 'case_number', direction: 'DESC'},
		limit,
	});
const oldestFirst = (limit: number) =>
	Cases.select({where: Cases.where.eq('guild_id'), orderBy: {col: 'case_number', direction: 'ASC'}, limit});
const userNewestFirst = (limit: number) =>
	CaseUsers.select({
		where: [
			CaseUsers.where.eq('user_id'),
			CaseUsers.where.eq('role'),
			CaseUsers.where.eq('guild_id'),
			CaseUsers.where.lt('case_number'),
		],
		orderBy: {col: 'case_number', direction: 'DESC'},
		limit,
	});

const DEFAULTS: Omit<SoverixCaseSettings, 'enabled'> = {
	retention_days: SOVERIX_CASE_DEFAULT_RETENTION_DAYS,
	log_channel_id: null,
	reasons: [],
	access: {warn: [], view: [], manage: []},
};

export function soverixCaseSettings(row: SoverixCaseGuildRow | null): SoverixCaseSettings {
	const stored: Partial<typeof DEFAULTS> = row ? JSON.parse(row.settings) : {};
	return {...DEFAULTS, ...stored, access: {...DEFAULTS.access, ...stored.access}, enabled: row?.enabled ?? false};
}

/** A voided case has none. An API from before the quotes voids a case without deleting it. */
export function soverixCaseQuote({quote, voided_at}: SoverixCaseRow): SoverixCaseQuote | null {
	return quote && voided_at === null ? (JSON.parse(quote) as SoverixCaseQuote) : null;
}

const numberKey = (guildId: GuildID) => `svx:case:number:${guildId}`;

async function inChunks<T>(items: ReadonlyArray<T>, run: (item: T) => Promise<unknown>): Promise<void> {
	for (let start = 0; start < items.length; start += WRITE_CHUNK) {
		await Promise.all(items.slice(start, start + WRITE_CHUNK).map(run));
	}
}

/** Every person of a case once, with the strongest role. */
function peopleOf(row: SoverixCaseRow): Array<SoverixCaseUserRow> {
	const shared = {
		guild_id: row.guild_id,
		case_number: row.case_number,
		kind: row.kind,
		created_at: row.created_at,
		voided: row.voided_at !== null,
	};
	const people: Array<SoverixCaseUserRow> = [{...shared, user_id: row.user_id, role: 'member'}];
	if (row.actor_id !== null) people.push({...shared, user_id: row.actor_id, role: 'actor'});
	for (const id of new Set([row.edited_by, row.voided_by])) {
		if (id !== null && id !== row.actor_id) people.push({...shared, user_id: id, role: 'editor'});
	}
	return people.filter(({user_id}) => user_id !== DELETED_USER_ID);
}

export class SoverixCaseRepository {
	/** The switch of the case log alone. The automation switch has to be on too. */
	async isSwitchedOn(): Promise<boolean> {
		return (await fetchOne<SoverixAutomationConfigRow>(FETCH_CONFIG.bind({key: SWITCH_KEY})))?.value === 'true';
	}

	async setSwitchedOn(on: boolean): Promise<void> {
		await upsertOne(SoverixAutomationConfig.upsertAll({key: SWITCH_KEY, value: String(on)}));
	}

	async getGuild(guildId: GuildID): Promise<SoverixCaseGuildRow | null> {
		return await fetchOne<SoverixCaseGuildRow>(FETCH_GUILD.bind({guild_id: guildId}));
	}

	async listGuilds(): Promise<Array<SoverixCaseGuildRow>> {
		return await fetchMany<SoverixCaseGuildRow>(LIST_GUILDS.bind({}));
	}

	async saveGuild(guildId: GuildID, userId: UserID, {enabled, ...settings}: SoverixCaseSettings): Promise<void> {
		await upsertOne(
			Guilds.upsertAll({
				guild_id: guildId,
				enabled,
				settings: JSON.stringify(settings),
				deleted: false,
				updated_by: userId,
				updated_at: new Date(),
			}),
		);
	}

	/** There may be many cases: the worker deletes them. */
	async markGuildDeleted(guildId: GuildID): Promise<void> {
		const row = await this.getGuild(guildId);
		if (row) await upsertOne(Guilds.upsertAll({...row, enabled: false, deleted: true}));
	}

	async deleteGuild(guildId: GuildID): Promise<void> {
		await deleteOneOrMany(Guilds.deleteByPk({guild_id: guildId}));
		await getKVClient().del(numberKey(guildId));
	}

	async create(row: Omit<SoverixCaseRow, 'case_number'>): Promise<SoverixCaseRow> {
		for (let attempt = 0; attempt < NUMBER_ATTEMPTS; attempt++) {
			const created = {...row, case_number: await this.nextNumber(row.guild_id)};
			// The counter is behind the table: it was lost, and somebody else is starting it again too.
			if (await this.get(row.guild_id, created.case_number)) continue;
			await this.save(created);
			return created;
		}
		throw new Error('Could not find a free case number');
	}

	/** The index goes in first: a case without it could survive the deletion of an account. */
	async save(row: SoverixCaseRow): Promise<void> {
		await Promise.all(peopleOf(row).map((person) => upsertOne(CaseUsers.upsertAll(person))));
		await upsertOne(
			Cases.upsertAll({
				...row,
				notice: row.notice ?? null,
				message_id: row.message_id ?? null,
				quote: row.quote ?? null,
			}),
		);
	}

	async get(guildId: GuildID, caseNumber: number): Promise<SoverixCaseRow | null> {
		return await fetchOne<SoverixCaseRow>(FETCH_CASE.bind({guild_id: guildId, case_number: caseNumber}));
	}

	async listNewest(guildId: GuildID, before: number, limit: number): Promise<Array<SoverixCaseRow>> {
		return await fetchMany<SoverixCaseRow>(newestFirst(limit).bind({guild_id: guildId, case_number: before}));
	}

	async listOldest(guildId: GuildID, limit: number): Promise<Array<SoverixCaseRow>> {
		return await fetchMany<SoverixCaseRow>(oldestFirst(limit).bind({guild_id: guildId}));
	}

	/** The cases of a member, or of a moderator, in one community. */
	async listNewestOf(
		guildId: GuildID,
		userId: UserID,
		role: 'member' | 'actor',
		before: number,
		limit: number,
	): Promise<Array<SoverixCaseUserRow>> {
		return await fetchMany<SoverixCaseUserRow>(
			userNewestFirst(limit).bind({user_id: userId, role, guild_id: guildId, case_number: before}),
		);
	}

	async delete(rows: ReadonlyArray<SoverixCaseRow>): Promise<void> {
		await inChunks(rows, async (row) => {
			await deleteOneOrMany(Cases.deleteByPk({guild_id: row.guild_id, case_number: row.case_number}));
			await Promise.all(peopleOf(row).map((person) => this.deletePerson(person)));
		});
	}

	/** Only for the export and the deletion of an account: the cases about somebody, in every community. */
	async listAbout(userId: UserID): Promise<Array<SoverixCaseRow>> {
		return await this.listAll(userId, 'member');
	}

	/** The cases about somebody go away. Where they were the moderator, nobody can tell any more who it was. */
	async deleteUser(userId: UserID): Promise<void> {
		await this.delete(await this.listAll(userId, 'member'));
		const gone = createUserID(DELETED_USER_ID);
		const without = (id: UserID | null) => (id === userId ? gone : id);
		for (const role of ['actor', 'editor'] as const) {
			await inChunks(await this.listAll(userId, role), (row) =>
				this.save({
					...row,
					actor_id: without(row.actor_id),
					edited_by: without(row.edited_by),
					voided_by: without(row.voided_by),
				}),
			);
		}
		for (const role of ['member', 'actor', 'editor'] as const) {
			await inChunks(await this.listIndex(userId, role), (person) => this.deletePerson(person));
		}
	}

	private async listIndex(userId: UserID, role: CaseRole): Promise<Array<SoverixCaseUserRow>> {
		return await fetchMany<SoverixCaseUserRow>(LIST_USER_CASES.bind({user_id: userId, role}));
	}

	private async listAll(userId: UserID, role: CaseRole): Promise<Array<SoverixCaseRow>> {
		const rows: Array<SoverixCaseRow> = [];
		await inChunks(await this.listIndex(userId, role), async ({guild_id, case_number}) => {
			const row = await this.get(guild_id, case_number);
			if (row) rows.push(row);
		});
		return rows;
	}

	private async deletePerson({user_id, role, guild_id, case_number}: SoverixCaseUserRow): Promise<void> {
		await deleteOneOrMany(CaseUsers.deleteByPk({user_id, role, guild_id, case_number}));
	}

	private async nextNumber(guildId: GuildID): Promise<number> {
		const kv = getKVClient();
		const key = numberKey(guildId);
		if ((await kv.get(key)) === null) {
			const [last] = await this.listNewest(guildId, Number.MAX_SAFE_INTEGER, 1);
			await kv.setnx(key, String(last?.case_number ?? 0));
		}
		return await kv.incr(key);
	}
}

export const soverixCaseRepository = new SoverixCaseRepository();
