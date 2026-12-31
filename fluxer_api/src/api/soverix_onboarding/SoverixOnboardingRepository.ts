// SPDX-License-Identifier: AGPL-3.0-or-later

import type {ChannelID, GuildID, RoleID, UserID} from '@app/api/BrandedTypes';
import {createRoleID} from '@app/api/BrandedTypes';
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

/* Soverix tables live here and not in Tables.ts, see SoverixGuildTagTables. */

export interface SoverixOnboardingGuildRow {
	guild_id: GuildID;
	enabled: boolean;
	/** JSON, see SoverixOnboardingSections. */
	sections: string;
	/** Goes up when the rules change. Members keep the version they accepted. */
	rules_version: number;
	/** Whoever joined before this is not held back. null: there are no rules to accept. */
	rules_since: Date | null;
	updated_by: UserID | null;
	updated_at: Date;
}

const Guilds = defineTable<SoverixOnboardingGuildRow, 'guild_id'>({
	name: 'soverix_onboarding_guilds',
	columns: ['guild_id', 'enabled', 'sections', 'rules_version', 'rules_since', 'updated_by', 'updated_at'],
	primaryKey: ['guild_id'],
});

/** A member who joined while the onboarding was on. It stays until they leave: it has what they accepted, and when. */
export interface SoverixOnboardingMemberRow {
	guild_id: GuildID;
	user_id: UserID;
	/** Written before the membership exists. A later membership of the same user starts again. */
	created_at: Date;
	step: string | null;
	channel_id: ChannelID | null;
	/** null: not accepted. */
	rules_version: number | null;
	rules_accepted_at: Date | null;
	/** JSON list of role IDs, sorted. Text, so that a write can depend on what it was. */
	waiting_roles: string | null;
	finished_at: Date | null;
	/** Whether the automation has queued the welcome message, or did not have to. */
	welcomed: boolean;
}

const Members = defineTable<SoverixOnboardingMemberRow, 'guild_id' | 'user_id', 'guild_id'>({
	name: 'soverix_onboarding_members',
	columns: [
		'guild_id',
		'user_id',
		'created_at',
		'step',
		'channel_id',
		'rules_version',
		'rules_accepted_at',
		'waiting_roles',
		'finished_at',
		'welcomed',
	],
	primaryKey: ['guild_id', 'user_id'],
	partitionKey: ['guild_id'],
});

export interface SoverixOnboardingImageRow {
	guild_id: GuildID;
	/** Every upload gets a new id, see SoverixServerHomeCover. */
	image_id: bigint;
	hash: string;
	uploaded_at: Date;
}

const Images = defineTable<SoverixOnboardingImageRow, 'guild_id'>({
	name: 'soverix_onboarding_images',
	columns: ['guild_id', 'image_id', 'hash', 'uploaded_at'],
	primaryKey: ['guild_id'],
});

interface ConfigRow {
	key: string;
	value: string;
}

const OnboardingConfig = defineTable<ConfigRow, 'key'>({
	name: 'soverix_onboarding_config',
	columns: ['key', 'value'],
	primaryKey: ['key'],
});

const ENABLED_KEY = 'enabled';
const FETCH_GUILD = Guilds.select({where: Guilds.where.eq('guild_id'), limit: 1});
const LIST_GUILDS = Guilds.select();
const FETCH_MEMBER = Members.select({where: [Members.where.eq('guild_id'), Members.where.eq('user_id')], limit: 1});
const FETCH_IMAGE = Images.select({where: Images.where.eq('guild_id'), limit: 1});
const LIST_IMAGES = Images.select();
const FETCH_CONFIG = OnboardingConfig.select({where: OnboardingConfig.where.eq('key'), limit: 1});

export const readSoverixWaitingRoles = (row: Pick<SoverixOnboardingMemberRow, 'waiting_roles'>): Array<RoleID> =>
	row.waiting_roles ? (JSON.parse(row.waiting_roles) as Array<string>).map((id) => createRoleID(BigInt(id))) : [];

export type SoverixOnboardingProgress = Partial<
	Pick<SoverixOnboardingMemberRow, 'step' | 'channel_id' | 'rules_version' | 'rules_accepted_at' | 'finished_at'>
>;

export class SoverixOnboardingRepository {
	/** Members the worker has to look at again. */
	readonly due = new SoverixMemberDueQueue('soverix_onboarding');

	async getGuild(guildId: GuildID): Promise<SoverixOnboardingGuildRow | null> {
		return await fetchOne<SoverixOnboardingGuildRow>(FETCH_GUILD.bind({guild_id: guildId}));
	}

	async listEnabledGuilds(): Promise<Array<SoverixOnboardingGuildRow>> {
		return (await fetchMany<SoverixOnboardingGuildRow>(LIST_GUILDS.bind({}))).filter((row) => row.enabled);
	}

	async upsertGuild(row: SoverixOnboardingGuildRow): Promise<void> {
		await upsertOne(Guilds.upsertAll(row));
	}

	/** With every member. */
	async deleteGuild(guildId: GuildID): Promise<void> {
		await deleteOneOrMany(Guilds.deleteByPk({guild_id: guildId}));
		await deleteOneOrMany(Members.deletePartition({guild_id: guildId}));
	}

	async getMember(guildId: GuildID, userId: UserID): Promise<SoverixOnboardingMemberRow | null> {
		return await fetchOne<SoverixOnboardingMemberRow>(FETCH_MEMBER.bind({guild_id: guildId, user_id: userId}));
	}

	async startMember(guildId: GuildID, userId: UserID): Promise<void> {
		await upsertOne(
			Members.upsertAll({
				guild_id: guildId,
				user_id: userId,
				created_at: new Date(),
				step: null,
				channel_id: null,
				rules_version: null,
				rules_accepted_at: null,
				waiting_roles: null,
				finished_at: null,
				welcomed: false,
			}),
		);
	}

	/** Changes only these columns, and only while it is still the same membership. Returns whether it was. */
	async updateMember(row: SoverixOnboardingMemberRow, progress: SoverixOnboardingProgress): Promise<boolean> {
		const patch = Object.fromEntries(
			Object.entries(progress).map(([column, value]) => [column, value === null ? Db.clear() : Db.set(value)]),
		);
		return await this.patchMember(row, patch, {created_at: row.created_at});
	}

	/** false: something else changed them meanwhile, or the membership ended. */
	async setWaitingRoles(row: SoverixOnboardingMemberRow, roleIds: Iterable<RoleID>): Promise<boolean> {
		const ids = [...new Set(roleIds)].map(String).sort();
		return await this.patchMember(
			row,
			{waiting_roles: ids.length > 0 ? Db.set(JSON.stringify(ids)) : Db.clear()},
			{created_at: row.created_at, waiting_roles: row.waiting_roles ?? null},
		);
	}

	/** true for one caller only. */
	async takeWelcome(row: SoverixOnboardingMemberRow): Promise<boolean> {
		return await this.patchMember(row, {welcomed: Db.set(true)}, {created_at: row.created_at, welcomed: false});
	}

	async deleteMember(guildId: GuildID, userId: UserID): Promise<void> {
		await deleteOneOrMany(Members.deleteByPk({guild_id: guildId, user_id: userId}));
	}

	async getImage(guildId: GuildID): Promise<SoverixOnboardingImageRow | null> {
		return await fetchOne<SoverixOnboardingImageRow>(FETCH_IMAGE.bind({guild_id: guildId}));
	}

	async listImages(): Promise<Array<SoverixOnboardingImageRow>> {
		return await fetchMany<SoverixOnboardingImageRow>(LIST_IMAGES.bind({}));
	}

	async upsertImage(row: SoverixOnboardingImageRow): Promise<void> {
		await upsertOne(Images.upsertAll(row));
	}

	async deleteImage(guildId: GuildID): Promise<void> {
		await deleteOneOrMany(Images.deleteByPk({guild_id: guildId}));
	}

	async isEnabled(): Promise<boolean> {
		return (await fetchOne<ConfigRow>(FETCH_CONFIG.bind({key: ENABLED_KEY})))?.value === 'true';
	}

	async setEnabled(enabled: boolean): Promise<void> {
		await upsertOne(OnboardingConfig.upsertAll({key: ENABLED_KEY, value: String(enabled)}));
	}

	private async patchMember(
		{guild_id, user_id}: SoverixOnboardingMemberRow,
		patch: Parameters<typeof Members.conditionalPatchByPk>[1],
		expected: Partial<SoverixOnboardingMemberRow>,
	): Promise<boolean> {
		return await executeConditional(Members.conditionalPatchByPk({guild_id, user_id}, patch, expected));
	}
}

export const soverixOnboardingRepository = new SoverixOnboardingRepository();
