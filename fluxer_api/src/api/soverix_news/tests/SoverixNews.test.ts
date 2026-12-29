// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, setUserACLs, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createUserID} from '@app/api/BrandedTypes';
import type {IGatewayService} from '@app/api/infrastructure/IGatewayService';
import {getGatewayService, getSnowflakeService} from '@app/api/middleware/ServiceRegistry';
import {getAssetDeletionQueue} from '@app/api/middleware/ServiceSingletons';
import {collectSoverixUserData} from '@app/api/soverix_levels/SoverixUserDataExport';
import {importSoverixNewsRelease} from '@app/api/soverix_news/SoverixNewsEntries';
import {parseSoverixNewsReleaseFile} from '@app/api/soverix_news/SoverixNewsReleaseCli';
import {soverixNewsRepository as news} from '@app/api/soverix_news/SoverixNewsRepository';
import {deleteSoverixNewsData} from '@app/api/soverix_news/SoverixNewsService';
import {pngOfWidth} from '@app/api/soverix_news/tests/SoverixNewsAdminAuditCases';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import type {MockSnowflakeService} from '@app/api/test/mocks/MockSnowflakeService';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {UserFlags} from '@fluxer/constants/src/UserConstants';
import type {
	SoverixNewsAdminEntry,
	SoverixNewsAdminResponse,
	SoverixNewsEntry,
	SoverixNewsHistoryResponse,
	SoverixNewsStateResponse,
} from '@fluxer/schema/src/domains/instance/SoverixNewsSchemas';
import {afterEach, beforeEach, describe, expect, type MockInstance, test, vi} from 'vitest';

const ADMIN = '/admin/soverix/news';
const OWN = '/users/@me/soverix-news';
const SECTION = {type: 'new', body: {en: 'Text', hu: 'Szöveg'}};
const DAY = 24 * 60 * 60 * 1000;

describe('Soverix news', () => {
	let harness: ApiTestHarness;
	let admin: TestAccount;
	let user: TestAccount;
	let dispatch: MockInstance<IGatewayService['dispatchPresence']>;

	const later = (time: number) => vi.setSystemTime(Date.now() + time);
	/** The ids of the tests have a clock of their own. It takes a millisecond per id and waits while it is
	 * ahead of the frozen clock, so it starts a little behind, and has to come back after the test. */
	const syncIds = () => (getSnowflakeService() as MockSnowflakeService).configure({startTimestampMs: Date.now() - 500});
	/** The id tells when the account was made. */
	const signUp = async () => {
		syncIds();
		return await createTestAccount(harness);
	};
	const write = (method: 'post' | 'put' | 'delete', path: string, body: unknown = {}, account = admin) =>
		createBuilder<SoverixNewsAdminEntry>(harness, account.token)[method](`${ADMIN}${path}`).body(body).executeRaw();
	const entry = async (title: string, extra: Record<string, unknown> = {}) => {
		const {response, json} = await write('post', '/entries', {title: {en: title}, sections: [SECTION], ...extra});
		expect(response.status).toBe(200);
		return json.id;
	};
	const publish = async (id: string, at?: Date) => {
		later(1000);
		const {response, json} = await write('post', `/entries/${id}/publish`, {publish_at: at?.toISOString()});
		expect(response.status).toBe(200);
		later(1000);
		return json;
	};
	const published = async (title: string, extra: Record<string, unknown> = {}) => {
		const id = await entry(title, extra);
		await publish(id);
		return id;
	};
	const enable = async (body: Record<string, unknown> = {enabled: true}) =>
		expect((await write('put', '/config', body)).response.status).toBe(200);
	const state = (account = user, version = '20261229.5') =>
		createBuilder<SoverixNewsStateResponse>(harness, account.token).get(`${OWN}?client_version=${version}`).execute();
	const unread = async (account = user, version?: string) =>
		(await state(account, version)).unread.map(({title}) => title.en);
	const history = async (account = user, query = 'client_version=20261229.5') =>
		(
			await createBuilder<SoverixNewsHistoryResponse>(harness, account.token).get(`${OWN}/history?${query}`).execute()
		).entries.map(({title}) => title.en);
	const popup = async (account = user) =>
		(
			await createBuilder<{open: boolean}>(harness, account.token)
				.post(`${OWN}/popup`)
				.body({client_version: '20261229.5'})
				.execute()
		).open;
	const read = (ids: Array<string>, account = user) =>
		createBuilder(harness, account.token).post(`${OWN}/read`).body({ids}).expect(204).execute();
	const autoShow = (value: boolean) =>
		createBuilder(harness, user.token).patch(OWN).body({auto_show: value}).expect(204).execute();

	beforeEach(async () => {
		harness = await createApiTestHarness();
		vi.useFakeTimers({toFake: ['Date'], now: Date.now()});
		admin = await createTestAccount(harness);
		await setUserACLs(harness, admin, ['admin:authenticate', 'instance:config:view', 'instance:config:update']);
		user = await createTestAccount(harness);
		dispatch = vi.spyOn(getGatewayService(), 'dispatchPresence');
	});
	afterEach(async () => {
		dispatch.mockRestore();
		vi.useRealTimers();
		syncIds();
		await harness.shutdown();
	});

	test('is off by default: nothing to read, no window, and the history refuses', async () => {
		await published('Hidden', {instant: true});
		expect(await state()).toEqual({enabled: false, can_preview: false, auto_show: true, unread: []});
		expect(await popup()).toBe(false);
		await createBuilder(harness, user.token).get(`${OWN}/history`).expect(403).execute();
		await enable();
		expect(await unread()).toEqual(['Hidden']);
	});

	test('collects everything unread, pinned first and then the newest', async () => {
		await enable();
		await published('Pinned', {pinned: true});
		await published('First');
		await published('Second');
		await entry('Draft');
		expect(await unread()).toEqual(['Pinned', 'Second', 'First']);
		expect(await history()).toEqual(['Second', 'First', 'Pinned']);
	});

	test('what appeared before the user signed up is only in the history', async () => {
		await enable();
		await published('Old', {pinned: true, instant: true});
		const newcomer = await signUp();
		// Neither the dot (unread) nor the window.
		expect(await unread(newcomer)).toEqual([]);
		expect(await popup(newcomer)).toBe(false);
		expect(await history(newcomer)).toEqual(['Old']);
		expect(await unread(user)).toEqual(['Old']);
		await published('New');
		expect(await unread(newcomer)).toEqual(['New']);
		expect(await popup(newcomer)).toBe(true);
	});

	test('a draft written before the sign-up and published after it is unread', async () => {
		await enable();
		const id = await entry('Late');
		later(DAY);
		const newcomer = await signUp();
		await publish(id);
		expect(await unread(newcomer)).toEqual(['Late']);
	});

	test('a scheduled entry appears at its time', async () => {
		await enable();
		const {status} = await publish(await entry('Tomorrow'), new Date(Date.now() + DAY));
		expect(status).toBe('scheduled');
		expect(await unread()).toEqual([]);
		expect(await history()).toEqual([]);
		later(DAY + 1000);
		expect(await unread()).toEqual(['Tomorrow']);
	});

	test('a time in the past means now', async () => {
		await enable();
		const {publish_at: at} = await publish(await entry('Backdated'), new Date(Date.now() - 30 * DAY));
		expect(Date.now() - Date.parse(at!)).toBeLessThan(DAY);
	});

	test('a version hides the entry from older clients until they update', async () => {
		await enable();
		await published('Versioned', {min_client_version: '2026.1229.10', release: '20261229.10'});
		await published('Everyone');
		expect(await unread(user, '20261229.9')).toEqual(['Everyone']);
		expect(await unread(user, 'dev')).toEqual(['Everyone']);
		expect(await history(user, 'client_version=2026.1229.9')).toEqual(['Everyone']);
		await read((await state(user, '20261229.9')).unread.map(({id}) => id));
		expect(await unread(user, '20261229.10')).toEqual(['Versioned']);
		expect(await unread(user, '2026.1229.10')).toEqual(['Versioned']);
	});

	test('reading counts for the account, and tells the other devices once', async () => {
		await enable();
		const first = await published('First');
		await published('Second');
		await read([first]);
		expect(await unread()).toEqual(['Second']);
		expect(dispatch).toHaveBeenCalledWith(
			expect.objectContaining({event: 'SOVERIX_NEWS_STATE', data: {read_ids: [first]}}),
		);
		dispatch.mockClear();
		await read([first]);
		expect(dispatch).not.toHaveBeenCalled();
		expect(await unread(admin)).toEqual(['Second', 'First']);
	});

	test('drafts and unknown entries cannot be read in advance', async () => {
		await enable();
		const draft = await entry('Draft');
		await read([draft, '00000000-0000-4000-8000-000000000000']);
		await publish(draft);
		expect(await unread()).toEqual(['Draft']);
	});

	test('an entry that was read stays read when it is withdrawn and published again', async () => {
		await enable();
		const id = await published('Again');
		await read([id]);
		expect((await write('post', `/entries/${id}/unpublish`)).json.status).toBe('draft');
		expect(await history()).toEqual([]);
		await read([await published('Other')]);
		await publish(id);
		expect(await unread()).toEqual([]);
	});

	describe('the window opens by itself', () => {
		beforeEach(() => enable());

		test('once per turn, then only after the pause', async () => {
			expect(await popup()).toBe(false);
			const first = await published('First');
			expect(await popup()).toBe(true);
			expect(await popup()).toBe(false);
			await read([first]);
			await published('Second');
			expect(await popup()).toBe(false);
			expect(await unread()).toEqual(['Second']);
			later(3 * DAY);
			expect(await popup()).toBe(true);
		});

		test('two devices at the same time open one window', async () => {
			await published('First');
			expect((await Promise.all([popup(), popup(), popup()])).filter(Boolean)).toHaveLength(1);
		});

		test('the pause can be changed', async () => {
			await enable({popup_gap_days: 0});
			await published('First');
			expect([await popup(), await popup()]).toEqual([true, true]);
		});

		test('an instant entry does not wait, but only once', async () => {
			await published('First');
			expect(await popup()).toBe(true);
			await published('Urgent', {instant: true});
			expect(await popup()).toBe(true);
			expect(await popup()).toBe(false);
		});

		test('never when the user turned it off, not even for an instant entry', async () => {
			await autoShow(false);
			expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({data: {auto_show: false}}));
			await published('Urgent', {instant: true});
			expect(await popup()).toBe(false);
			expect(await state()).toMatchObject({auto_show: false, unread: [{title: {en: 'Urgent'}}]});
			await autoShow(true);
			expect(await popup()).toBe(true);
		});
	});

	test('the history comes in pages', async () => {
		await enable();
		for (let index = 0; index < 12; index += 1) await published(`Entry ${index}`);
		const first = await createBuilder<SoverixNewsHistoryResponse>(harness, user.token).get(`${OWN}/history`).execute();
		expect(first.entries).toHaveLength(10);
		expect(first.has_more).toBe(true);
		expect(await history(user, 'offset=10')).toEqual(['Entry 1', 'Entry 0']);
	});

	test('only staff can look at the drafts, also while it is turned off', async () => {
		await entry('Draft');
		await publish(await entry('Tomorrow'), new Date(Date.now() + DAY));
		await published('Live');
		const drafts = () => createBuilder<{entries: Array<SoverixNewsEntry>}>(harness, user.token).get(`${OWN}/drafts`);
		await drafts().expect(403).execute();
		await createBuilder(harness, '')
			.patch(`/test/users/${user.userId}/flags`)
			.body({flags: UserFlags.STAFF.toString()})
			.execute();
		expect((await drafts().execute()).entries.map(({title}) => title.en)).toEqual(['Tomorrow', 'Draft']);
		expect(await state()).toMatchObject({enabled: false, can_preview: true});
	});

	describe('the admin panel', () => {
		test('needs the rights', async () => {
			expect((await write('post', '/entries', {title: {en: 'No'}, sections: []}, user)).response.status).toBe(403);
			await setUserACLs(harness, admin, ['admin:authenticate', 'instance:config:view']);
			expect((await write('post', '/entries', {title: {en: 'No'}, sections: []})).response.status).toBe(403);
			await createBuilder(harness, admin.token).get(ADMIN).expect(200).execute();
		});

		test('checks the content', async () => {
			const bad = [
				{title: {en: ''}, sections: [SECTION]},
				{title: {hu: 'Csak magyar'}, sections: [SECTION]},
				{title: {en: 'A'}, sections: [{type: 'custom', body: {en: 'Text'}}]},
				{title: {en: 'A'}, sections: [{type: 'custom', title: {en: 'T'}, color: '#ff0000', body: {en: 'Text'}}]},
				{title: {en: 'A'}, sections: Array.from({length: 13}, () => SECTION)},
				{title: {en: 'A'}, sections: [SECTION], min_client_version: 'latest'},
			];
			for (const body of bad) expect((await write('post', '/entries', body)).response.status).toBe(400);
		});

		test('an empty Hungarian text falls back, and only custom sections keep a title and a color', async () => {
			const id = await entry('Titles', {
				title: {en: 'Titles', hu: ' '},
				sections: [
					{...SECTION, title: {en: 'Dropped'}, color: 'teal'},
					{type: 'custom', title: {en: 'Kept', hu: 'Marad'}, color: 'teal', body: {en: 'Text'}},
				],
			});
			const {entries} = await createBuilder<SoverixNewsAdminResponse>(harness, admin.token).get(ADMIN).execute();
			expect(entries.find((item) => item.id === id)).toMatchObject({
				title: {en: 'Titles', hu: null},
				status: 'draft',
				source: 'admin',
				sections: [
					{type: 'new', title: null, color: null},
					{type: 'custom', title: {en: 'Kept', hu: 'Marad'}, color: 'teal', body: {en: 'Text', hu: null}},
				],
			});
		});

		test('an entry without sections cannot be published, nor emptied afterwards', async () => {
			const empty = await entry('Empty', {sections: []});
			expect((await write('post', `/entries/${empty}/publish`)).response.status).toBe(400);
			const id = await published('Full');
			const emptied = await write('put', `/entries/${id}`, {title: {en: 'Full'}, sections: []});
			expect(emptied.response.status).toBe(400);
		});

		test('edits and deletes', async () => {
			await enable();
			const id = await published('Typo');
			await write('put', `/entries/${id}`, {title: {en: 'Fixed'}, sections: [SECTION]});
			expect(await unread()).toEqual(['Fixed']);
			expect((await write('delete', `/entries/${id}`)).response.status).toBe(200);
			expect(await unread()).toEqual([]);
			expect((await write('delete', `/entries/${id}`)).response.status).toBe(404);
		});

		test('replaces and removes the cover, and frees the old image', async () => {
			const id = await entry('Cover');
			const put = (image: string) => write('put', `/entries/${id}/cover`, {image});
			expect((await put(pngOfWidth(320))).response.status).toBe(400);
			expect((await put('bm9wZQ==')).response.status).toBe(400);
			const first = (await put(pngOfWidth(1280))).json.cover!;
			expect(first).toMatchObject({width: 1280, height: 480});
			const second = (await put(pngOfWidth(1920))).json.cover!;
			// Saving the text keeps the image.
			await write('put', `/entries/${id}`, {title: {en: 'Cover'}, sections: [SECTION]});
			expect((await write('delete', `/entries/${id}/cover`)).json.cover).toBeNull();
			const keys = (await getAssetDeletionQueue().getBatch(100)).map(({s3Key}) => s3Key);
			for (const cover of [first, second]) expect(keys).toContain(`banners/${cover.id}/${cover.hash}`);
		});
	});

	describe('a release file', () => {
		const file = (extra: Record<string, unknown> = {}) =>
			JSON.stringify({
				release: '20261230.1',
				min_client_version: '20261230.1',
				title: {en: 'Release', hu: 'Kiadás'},
				sections: [SECTION],
				...extra,
			});
		const load = (text = file()) => importSoverixNewsRelease(parseSoverixNewsReleaseFile(text));

		test('becomes a draft that nobody gets', async () => {
			await enable();
			expect(await load()).toMatchObject({result: 'created'});
			const [row] = await news.listEntries();
			expect(row).toMatchObject({publish_at: null, source: 'release', release: '20261230.1', instant: false});
			expect(await unread(user, '20261230.1')).toEqual([]);
		});

		test('changes nothing when the release has an entry, or had one that staff deleted', async () => {
			await load();
			const [row] = await news.listEntries();
			expect(await load(file({title: {en: 'Changed'}}))).toEqual({result: 'exists', release: '20261230.1'});
			expect(await news.listEntries()).toEqual([row]);
			await write('delete', `/entries/${row!.entry_id}`);
			expect(await load()).toMatchObject({result: 'exists'});
			await entry('By hand', {release: '20261230.2'});
			expect(await load(file({release: '20261230.2'}))).toMatchObject({result: 'exists'});
			expect(await news.listEntries()).toHaveLength(1);
		});

		test('can say that there is nothing to tell', async () => {
			expect(await load('{"release":"20261230.1","skip":true}')).toEqual({result: 'skipped', release: '20261230.1'});
			expect(await news.listEntries()).toEqual([]);
		});

		test('adds nothing when it cannot be logged', async () => {
			const parsed = parseSoverixNewsReleaseFile(file());
			await expect(importSoverixNewsRelease(parsed, () => Promise.reject(new Error('down')))).rejects.toThrow('down');
			expect(await news.listEntries()).toEqual([]);
			expect(await load()).toMatchObject({result: 'created'});
		});

		test.each([
			{publish_at: '2026-12-30T10:00:00Z'},
			{status: 'published'},
			{instant: true},
			{sections: []},
			{min_client_version: undefined},
			{release: 'latest'},
		])('refuses %j', (extra) => {
			expect(() => parseSoverixNewsReleaseFile(file(extra))).toThrow();
		});
	});

	test('the data of the user is exported, and goes with the account', async () => {
		await enable();
		const id = await published('Read');
		await popup();
		await read([id]);
		const userId = createUserID(BigInt(user.userId));
		const exported = (await collectSoverixUserData(userId)).find(({name}) => name === 'soverix/news.json');
		expect(exported?.data).toMatchObject({auto_show: true, read_entry_ids: [id]});
		await deleteSoverixNewsData(userId);
		expect(await news.getUser(userId)).toBeNull();
	});
});
