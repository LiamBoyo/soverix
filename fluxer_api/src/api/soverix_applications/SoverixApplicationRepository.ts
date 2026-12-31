// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ChannelID, GuildID, RoleID, UserID} from '@app/api/BrandedTypes';
import {
	deleteOneOrMany,
	executeConditional,
	fetchMany,
	fetchOne,
	upsertOne,
} from '@app/api/database/CassandraQueryExecution';
import {defineTable} from '@app/api/database/CassandraTableDsl';
import {Db} from '@app/api/database/CassandraTypes';
import {SoverixMemberDueQueue} from '@app/api/soverix_automation/SoverixMemberDueQueue';
import type {SoverixApplicationStatus} from '@fluxer/constants/src/SoverixApplicationConstants';
import type {
	SoverixAnsweredQuestion,
	SoverixQuestion,
} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';

/* Soverix tables live here and not in Tables.ts, see SoverixGuildTagTables. */

export interface SoverixApplicationGuildRow {
	guild_id: GuildID;
	enabled: boolean;
	/** JSON, a list of SoverixQuestion. */
	questions: string;
	/** Goes up when the questions change. */
	form_version: number;
	/** JSON, see SoverixReviewers. */
	reviewers: string;
	cooldown_days: number;
	channel_id: ChannelID | null;
	/** What the worker does with the open applications of a community that takes no more. null: they stay. */
	leftovers: string | null;
	leftovers_by: UserID | null;
	updated_by: UserID | null;
	updated_at: Date;
}

const Guilds = defineTable<SoverixApplicationGuildRow, 'guild_id'>({
	name: 'soverix_application_guilds',
	columns: [
		'guild_id',
		'enabled',
		'questions',
		'form_version',
		'reviewers',
		'cooldown_days',
		'channel_id',
		'leftovers',
		'leftovers_by',
		'updated_by',
		'updated_at',
	],
	primaryKey: ['guild_id'],
});

/**
 * One user has one application in a community, a new one takes the place of the last one. The answers are in a table of
 * their own: they go away earlier than this row, and the lists do not need them.
 */
export interface SoverixApplicationRow {
	guild_id: GuildID;
	user_id: UserID;
	/** A new one for every attempt. */
	application_id: string;
	status: SoverixApplicationStatus;
	created_at: Date;
	/** When it got this status. */
	changed_at: Date;
	/** When the worker looks at it again. */
	until: Date;
	attempt: number;
	/** The rules they accepted with it. null: there were none. */
	rules_version: number | null;
	rules_accepted_at: Date | null;
	/** How they got here. The membership keeps it. */
	join_source: number;
	invite_code: string | null;
	inviter_id: UserID | null;
	/** Only for the reviewers. */
	decided_by: UserID | null;
	reason: string | null;
	reason_shared: boolean;
}

const Applications = defineTable<SoverixApplicationRow, 'guild_id' | 'user_id', 'guild_id'>({
	name: 'soverix_applications',
	columns: [
		'guild_id',
		'user_id',
		'application_id',
		'status',
		'created_at',
		'changed_at',
		'until',
		'attempt',
		'rules_version',
		'rules_accepted_at',
		'join_source',
		'invite_code',
		'inviter_id',
		'decided_by',
		'reason',
		'reason_shared',
	],
	primaryKey: ['guild_id', 'user_id'],
	partitionKey: ['guild_id'],
});

interface AnswersRow {
	guild_id: GuildID;
	user_id: UserID;
	application_id: string;
	/** JSON, a list of SoverixAnsweredQuestion: the questions are kept as they were. */
	answers: string;
}

const Answers = defineTable<AnswersRow, 'guild_id' | 'user_id', 'guild_id'>({
	name: 'soverix_application_answers',
	columns: ['guild_id', 'user_id', 'application_id', 'answers'],
	primaryKey: ['guild_id', 'user_id'],
	partitionKey: ['guild_id'],
});

/** Where a user has an application. Written first, so it can be there without one but never the other way round. */
interface UserIndexRow {
	user_id: UserID;
	guild_id: GuildID;
}

const UserIndex = defineTable<UserIndexRow, 'user_id' | 'guild_id', 'user_id'>({
	name: 'soverix_applications_by_user',
	columns: ['user_id', 'guild_id'],
	primaryKey: ['user_id', 'guild_id'],
	partitionKey: ['user_id'],
});

/** When a member got a role of the reviewers. */
interface ReviewerRoleRow {
	guild_id: GuildID;
	user_id: UserID;
	role_id: RoleID;
	gained_at: Date;
}

const ReviewerRoles = defineTable<ReviewerRoleRow, 'guild_id' | 'user_id' | 'role_id', 'guild_id'>({
	name: 'soverix_application_reviewer_roles',
	columns: ['guild_id', 'user_id', 'role_id', 'gained_at'],
	primaryKey: ['guild_id', 'user_id', 'role_id'],
	partitionKey: ['guild_id'],
});

interface ConfigRow {
	key: string;
	value: string;
}

const Config = defineTable<ConfigRow, 'key'>({
	name: 'soverix_application_config',
	columns: ['key', 'value'],
	primaryKey: ['key'],
});

const ENABLED_KEY = 'enabled';
const STOPPED_KEY = 'stopped_guilds';
const FETCH_GUILD = Guilds.select({where: Guilds.where.eq('guild_id'), limit: 1});
const LIST_GUILDS = Guilds.select();
const FETCH = Applications.select({
	where: [Applications.where.eq('guild_id'), Applications.where.eq('user_id')],
	limit: 1,
});
const LIST = Applications.select({where: Applications.where.eq('guild_id')});
const FETCH_ANSWERS = Answers.select({where: [Answers.where.eq('guild_id'), Answers.where.eq('user_id')], limit: 1});
const LIST_BY_USER = UserIndex.select({where: UserIndex.where.eq('user_id')});
const LIST_REVIEWER_ROLES = ReviewerRoles.select({
	where: [ReviewerRoles.where.eq('guild_id'), ReviewerRoles.where.eq('user_id')],
});
const FETCH_CONFIG = Config.select({where: Config.where.eq('key'), limit: 1});

/** With the time of the choice: whoever was added later does not see what had been decided by then. */
export interface SoverixReviewers {
	roles: Array<{id: string; added_at: string}>;
	users: Array<{id: string; added_at: string}>;
}

export const readSoverixReviewers = (row: Pick<SoverixApplicationGuildRow, 'reviewers'> | null): SoverixReviewers =>
	row ? JSON.parse(row.reviewers) : {roles: [], users: []};

export const readSoverixQuestions = (
	row: Pick<SoverixApplicationGuildRow, 'questions'> | null,
): Array<SoverixQuestion> => (row ? JSON.parse(row.questions) : []);

export type SoverixApplicationChange = Partial<
	Pick<
		SoverixApplicationRow,
		'status' | 'changed_at' | 'until' | 'decided_by' | 'reason' | 'reason_shared' | 'inviter_id'
	>
>;

export class SoverixApplicationRepository {
	/** Applications the worker has to look at. */
	readonly due = new SoverixMemberDueQueue('soverix_application');

	async getGuild(guildId: GuildID): Promise<SoverixApplicationGuildRow | null> {
		return await fetchOne<SoverixApplicationGuildRow>(FETCH_GUILD.bind({guild_id: guildId}));
	}

	/** Every community that ever saved something. */
	async listGuilds(): Promise<Array<SoverixApplicationGuildRow>> {
		return await fetchMany<SoverixApplicationGuildRow>(LIST_GUILDS.bind({}));
	}

	async upsertGuild(row: SoverixApplicationGuildRow): Promise<void> {
		await upsertOne(Guilds.upsertAll(row));
	}

	async get(guildId: GuildID, userId: UserID): Promise<SoverixApplicationRow | null> {
		return await fetchOne<SoverixApplicationRow>(FETCH.bind({guild_id: guildId, user_id: userId}));
	}

	async list(guildId: GuildID): Promise<Array<SoverixApplicationRow>> {
		return await fetchMany<SoverixApplicationRow>(LIST.bind({guild_id: guildId}));
	}

	async listByUser(userId: UserID): Promise<Array<SoverixApplicationRow>> {
		const index = await fetchMany<UserIndexRow>(LIST_BY_USER.bind({user_id: userId}));
		const rows = await Promise.all(index.map(({guild_id: guildId}) => this.get(guildId, userId)));
		return rows.filter((row) => row !== null);
	}

	/** Takes the place of the last one. Call it under the lock of the user. */
	async create(row: SoverixApplicationRow, answers: ReadonlyArray<SoverixAnsweredQuestion>): Promise<void> {
		const {guild_id, user_id, application_id} = row;
		await upsertOne(UserIndex.upsertAll({user_id, guild_id}));
		await this.due.schedule(guild_id, user_id, row.until.getTime());
		await upsertOne(Answers.upsertAll({guild_id, user_id, application_id, answers: JSON.stringify(answers)}));
		await upsertOne(Applications.upsertAll(row));
	}

	/**
	 * Only while it is the same application in the same status: of two reviewers one wins. Returns what it is then, or
	 * null when somebody was faster.
	 */
	async change(row: SoverixApplicationRow, change: SoverixApplicationChange): Promise<SoverixApplicationRow | null> {
		const {guild_id, user_id, application_id, status} = row;
		if (change.until) await this.due.schedule(guild_id, user_id, change.until.getTime());
		const patch = Object.fromEntries(
			Object.entries(change).map(([column, value]) => [column, value === null ? Db.clear() : Db.set(value)]),
		);
		const query = Applications.conditionalPatchByPk({guild_id, user_id}, patch, {application_id, status});
		return (await executeConditional(query)) ? {...row, ...change} : null;
	}

	/** null: they are deleted, or they belong to another attempt. */
	async getAnswers(row: SoverixApplicationRow): Promise<Array<SoverixAnsweredQuestion> | null> {
		const {guild_id, user_id, application_id} = row;
		const answers = await fetchOne<AnswersRow>(FETCH_ANSWERS.bind({guild_id, user_id}));
		return answers?.application_id === application_id ? JSON.parse(answers.answers) : null;
	}

	/** Not the ones of a newer attempt. */
	async deleteAnswers({guild_id, user_id, application_id}: SoverixApplicationRow): Promise<void> {
		await executeConditional(Answers.conditionalDeleteByPk({guild_id, user_id}, {application_id}));
	}

	/** With the answers. Nothing happens when there is a newer attempt or another status by now. */
	async delete(row: SoverixApplicationRow): Promise<boolean> {
		const {guild_id, user_id, application_id, status} = row;
		await this.deleteAnswers(row);
		const deleted = await executeConditional(
			Applications.conditionalDeleteByPk({guild_id, user_id}, {application_id, status}),
		);
		if (deleted) {
			await deleteOneOrMany(UserIndex.deleteByPk({user_id, guild_id}));
			// A new attempt could have come in between.
			if (await this.get(guild_id, user_id)) await upsertOne(UserIndex.upsertAll({user_id, guild_id}));
		}
		return deleted;
	}

	async deleteUser(userId: UserID): Promise<void> {
		for (const {guild_id} of await fetchMany<UserIndexRow>(LIST_BY_USER.bind({user_id: userId}))) {
			await deleteOneOrMany(Answers.deleteByPk({guild_id, user_id: userId}));
			await deleteOneOrMany(Applications.deleteByPk({guild_id, user_id: userId}));
		}
		await deleteOneOrMany(UserIndex.deletePartition({user_id: userId}));
	}

	async deleteGuild(guildId: GuildID): Promise<void> {
		for (const {user_id} of await this.list(guildId)) {
			await deleteOneOrMany(UserIndex.deleteByPk({user_id, guild_id: guildId}));
		}
		await deleteOneOrMany(Answers.deletePartition({guild_id: guildId}));
		await deleteOneOrMany(Applications.deletePartition({guild_id: guildId}));
		await deleteOneOrMany(ReviewerRoles.deletePartition({guild_id: guildId}));
		await deleteOneOrMany(Guilds.deleteByPk({guild_id: guildId}));
	}

	async noteReviewerRole(guildId: GuildID, userId: UserID, roleId: RoleID): Promise<void> {
		await upsertOne(
			ReviewerRoles.upsertAll({guild_id: guildId, user_id: userId, role_id: roleId, gained_at: new Date()}),
		);
	}

	async listReviewerRoles(guildId: GuildID, userId: UserID): Promise<Map<string, Date>> {
		const rows = await fetchMany<ReviewerRoleRow>(LIST_REVIEWER_ROLES.bind({guild_id: guildId, user_id: userId}));
		return new Map(rows.map((row) => [row.role_id.toString(), row.gained_at]));
	}

	async forgetReviewerRoles(guildId: GuildID, userId: UserID): Promise<void> {
		for (const {role_id} of await fetchMany<ReviewerRoleRow>(
			LIST_REVIEWER_ROLES.bind({guild_id: guildId, user_id: userId}),
		)) {
			await deleteOneOrMany(ReviewerRoles.deleteByPk({guild_id: guildId, user_id: userId, role_id}));
		}
	}

	async isEnabled(): Promise<boolean> {
		return (await this.getConfig(ENABLED_KEY)) === 'true';
	}

	async setEnabled(enabled: boolean): Promise<void> {
		await upsertOne(Config.upsertAll({key: ENABLED_KEY, value: String(enabled)}));
	}

	/** The communities whose invites staff paused from the admin panel, before going back to an older version. */
	async listStoppedGuilds(): Promise<Array<string>> {
		return JSON.parse((await this.getConfig(STOPPED_KEY)) ?? '[]');
	}

	async setStoppedGuilds(guildIds: Iterable<string>): Promise<void> {
		await upsertOne(Config.upsertAll({key: STOPPED_KEY, value: JSON.stringify([...new Set(guildIds)])}));
	}

	private async getConfig(key: string): Promise<string | null> {
		return (await fetchOne<ConfigRow>(FETCH_CONFIG.bind({key})))?.value ?? null;
	}
}

export const soverixApplicationRepository = new SoverixApplicationRepository();
