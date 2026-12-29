// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {deleteOneOrMany, fetchMany, fetchOne, upsertOne} from '@app/api/database/CassandraQueryExecution';
import {defineTable} from '@app/api/database/CassandraTableDsl';

/* Soverix tables live here and not in Tables.ts, see SoverixGuildTagTables. */

export interface SoverixNewsEntryRow {
	/** UUID */
	entry_id: string;
	/** null: a draft. In the future: scheduled. There is no job for it, every read compares it with the clock. */
	publish_at: Date | null;
	/** The release this entry belongs to. A deploy adds nothing for a release that has an entry. */
	release: string | null;
	/** Only clients of at least this release get the entry. null: all clients. */
	min_client_version: string | null;
	pinned: boolean;
	/** Does not wait for the pause between two windows. */
	instant: boolean;
	/** JSON of SoverixNewsContent. */
	content: string;
	/** JSON of SoverixNewsCover, or null. */
	cover: string | null;
	source: 'admin' | 'release';
	created_at: Date;
	updated_at: Date;
}

const Entries = defineTable<SoverixNewsEntryRow, 'entry_id'>({
	name: 'soverix_news_entries',
	columns: [
		'entry_id',
		'publish_at',
		'release',
		'min_client_version',
		'pinned',
		'instant',
		'content',
		'cover',
		'source',
		'created_at',
		'updated_at',
	],
	primaryKey: ['entry_id'],
});

/** The releases whose file was loaded once. A draft that staff deleted must not come back with the next deploy step. */
interface ImportRow {
	release: string;
	imported_at: Date;
}

const Imports = defineTable<ImportRow, 'release'>({
	name: 'soverix_news_imports',
	columns: ['release', 'imported_at'],
	primaryKey: ['release'],
});

export interface SoverixNewsUserRow {
	user_id: UserID;
	/** JSON array of entry ids. Not a date: an entry for a newer client appears later than one published after it. */
	read_ids: string;
	/** JSON array: entries that a window has opened for by itself. */
	popup_ids: string;
	last_popup_at: Date | null;
	auto_show: boolean;
	updated_at: Date;
}

const Users = defineTable<SoverixNewsUserRow, 'user_id'>({
	name: 'soverix_news_users',
	columns: ['user_id', 'read_ids', 'popup_ids', 'last_popup_at', 'auto_show', 'updated_at'],
	primaryKey: ['user_id'],
});

interface ConfigRow {
	key: string;
	value: string;
}

const NewsConfig = defineTable<ConfigRow, 'key'>({
	name: 'soverix_news_config',
	columns: ['key', 'value'],
	primaryKey: ['key'],
});

const LIST_ENTRIES = Entries.select();
const FETCH_ENTRY = Entries.select({where: Entries.where.eq('entry_id'), limit: 1});
const FETCH_IMPORT = Imports.select({where: Imports.where.eq('release'), limit: 1});
const FETCH_USER = Users.select({where: Users.where.eq('user_id'), limit: 1});
const LIST_CONFIG = NewsConfig.select();

export const soverixNewsRepository = {
	listEntries: async () => await fetchMany<SoverixNewsEntryRow>(LIST_ENTRIES.bind({})),
	getEntry: async (id: string) => await fetchOne<SoverixNewsEntryRow>(FETCH_ENTRY.bind({entry_id: id})),
	upsertEntry: async (row: SoverixNewsEntryRow) => {
		await upsertOne(Entries.upsertAll(row));
	},
	deleteEntry: async (id: string) => {
		await deleteOneOrMany(Entries.deleteByPk({entry_id: id}));
	},

	wasImported: async (release: string) => (await fetchOne<ImportRow>(FETCH_IMPORT.bind({release}))) !== null,
	markImported: async (release: string) => {
		await upsertOne(Imports.upsertAll({release, imported_at: new Date()}));
	},

	getUser: async (userId: UserID) => await fetchOne<SoverixNewsUserRow>(FETCH_USER.bind({user_id: userId})),
	upsertUser: async (row: SoverixNewsUserRow) => {
		await upsertOne(Users.upsertAll(row));
	},
	deleteUser: async (userId: UserID) => {
		await deleteOneOrMany(Users.deleteByPk({user_id: userId}));
	},

	getConfig: async () => new Map((await fetchMany<ConfigRow>(LIST_CONFIG.bind({}))).map((row) => [row.key, row.value])),
	setConfig: async (key: 'enabled' | 'popup_gap_days', value: string) => {
		await upsertOne(NewsConfig.upsertAll({key, value}));
	},
};
