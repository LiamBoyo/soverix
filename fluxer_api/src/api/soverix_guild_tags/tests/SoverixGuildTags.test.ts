// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, setUserACLs, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createGuildID, createUserID} from '@app/api/BrandedTypes';
import {getGifDataUrl, getPngDataUrl} from '@app/api/emoji/tests/EmojiTestUtils';
import {processRecordedGuildDeletions, recordGuildDeletions} from '@app/api/guild/tests/GuildDeletionTestUtils';
import {leaveGuild, setupTestGuildWithMembers} from '@app/api/guild/tests/GuildTestUtils';
import {getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {soverixGuildTagRepository as tags} from '@app/api/soverix_guild_tags/SoverixGuildTagRepository';
import {foldSoverixGuildTag, isSoverixGuildTagBlocked} from '@app/api/soverix_guild_tags/SoverixGuildTagRules';
import {parseSoverixGuildTag} from '@app/api/soverix_guild_tags/SoverixGuildTagSnapshot';
import {soverixGuildTagSyncTask} from '@app/api/soverix_guild_tags/SoverixGuildTagSync';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import type {RecordingWorkerService} from '@app/api/test/RecordingWorkerService';
import {createTestWorkerHelpers} from '@app/api/test/SyncTaskWorkerService';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {UserFlags} from '@fluxer/constants/src/UserConstants';
import type {SoverixGuildTagIconCategory} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';

const TAG = {enabled: true, tag: 'abc1', badge: 'star', color: 0x112233};

describe('Soverix guild tag rules', () => {
	const blocked = [
		{phrase: 'MOD', mode: 'exact'},
		{phrase: 'SS', mode: 'contains'},
	] as const;
	test.each(['MOD', 'M0D', 'm0d', '55', '5SA', 'XS5'])('blocks %s', (tag) => {
		expect(isSoverixGuildTagBlocked(tag, blocked)).toBe(true);
	});
	test.each(['MODE', 'XMOD', 'SAS', 'ABC'])('allows %s', (tag) => {
		expect(isSoverixGuildTagBlocked(tag, blocked)).toBe(false);
	});
	test('folds 1 and L to the same letter', () => {
		expect(foldSoverixGuildTag('F1UX')).toBe(foldSoverixGuildTag('FLUX'));
	});
	test('reads a broken snapshot as no tag', () => {
		expect(parseSoverixGuildTag('{nope')).toBeNull();
		expect(parseSoverixGuildTag('{"guild_id":"1","tag":"AB","badge":"gone","color":1}')).toBeNull();
		expect(parseSoverixGuildTag(null)).toBeNull();
	});
});

describe('Soverix guild tags', () => {
	let harness: ApiTestHarness;
	let worker: RecordingWorkerService;
	let owner: TestAccount;
	let member: TestAccount;
	let guildId: string;

	async function runJobs(): Promise<void> {
		for (;;) {
			const index = worker.jobs.findIndex((job) => job.taskType === 'soverixGuildTagSync');
			if (index < 0) return;
			const [job] = worker.jobs.splice(index, 1);
			await soverixGuildTagSyncTask(job!.payload, createTestWorkerHelpers());
		}
	}
	const save = (body: Record<string, unknown>, token = owner.token) =>
		createBuilder(harness, token).put(`/guilds/${guildId}/soverix-tag`).body(body).executeRaw();
	const wear = (guild: string | null, token = member.token) =>
		createBuilder(harness, token).put('/users/@me/soverix-guild-tag').body({guild_id: guild}).executeRaw();
	const worn = async (token = member.token) => {
		await runJobs();
		const me = await createBuilder<{soverix_guild_tag: {tag: string} | null}>(harness, token)
			.get('/users/@me')
			.execute();
		return me.soverix_guild_tag;
	};
	const expireCooldown = async () => {
		const row = (await tags.getTag(createGuildID(BigInt(guildId))))!;
		await tags.upsertTag({...row, changed_at: new Date(Date.now() - 25 * 60 * 60 * 1000)});
	};

	beforeEach(async () => {
		harness = await createApiTestHarness();
		worker = recordGuildDeletions();
		const setup = await setupTestGuildWithMembers(harness, 1);
		owner = setup.owner;
		member = setup.members[0]!;
		guildId = setup.guild.id;
		await tags.setEnabled(true);
	});
	afterEach(async () => {
		await harness?.shutdown();
	});

	test('is off by default and sends null', async () => {
		await tags.setEnabled(false);
		expect((await save(TAG)).response.status).toBe(403);
		expect((await wear(guildId)).response.status).toBe(403);
		expect(await worn()).toBeNull();
	});

	test('a member wears the upper-cased tag, and can take it off', async () => {
		expect((await save(TAG)).response.status).toBe(200);
		expect((await wear(guildId)).response.status).toBe(200);
		expect(await worn()).toEqual({guild_id: guildId, tag: 'ABC1', badge: 'star', color: 0x112233});
		await wear(null);
		expect(await worn()).toBeNull();
	});

	test.each(['A', 'ABCDE', 'ÁB', 'A-B', 'ıß'])('rejects the tag %s', async (tag) => {
		expect((await save({...TAG, tag})).response.status).toBe(400);
	});

	test('rejects reserved tags and their lookalikes', async () => {
		for (const tag of ['SVRX', 'M0D', '5Y5']) {
			const {response, text} = await save({...TAG, tag});
			expect(response.status).toBe(400);
			expect(text).toContain('SOVERIX_GUILD_TAG_BLOCKED');
		}
	});

	test('needs MANAGE_GUILD to edit and membership to wear', async () => {
		expect((await save(TAG, member.token)).response.status).toBe(403);
		await save(TAG);
		const outsider = await createTestAccount(harness);
		expect((await wear(guildId, outsider.token)).response.status).toBe(404);
		expect(await worn(outsider.token)).toBeNull();
	});

	test('allows one change in 24 hours after the first setup', async () => {
		await save(TAG);
		await wear(guildId);
		expect((await save({...TAG, tag: 'NEW'})).response.status).toBe(200);
		expect((await worn())?.tag).toBe('NEW');
		const {response, text} = await save({...TAG, enabled: false});
		expect(response.status).toBe(400);
		expect(text).toContain('SOVERIX_GUILD_TAG_COOLDOWN');
		expect((await save({...TAG, tag: 'NEW'})).response.status).toBe(200);
	});

	test('turning the tag off hides it and turning it on brings it back', async () => {
		await save(TAG);
		await wear(guildId);
		await save({...TAG, enabled: false});
		expect(await worn()).toBeNull();
		await expireCooldown();
		await save(TAG);
		expect((await worn())?.tag).toBe('ABC1');
	});

	test('a user who picked another tag does not get the old one back', async () => {
		await save(TAG);
		await wear(guildId);
		const first = guildId;
		await save({...TAG, enabled: false});
		await runJobs();
		const other = await createBuilder<{id: string}>(harness, member.token)
			.post('/guilds')
			.body({name: 'Other'})
			.execute();
		guildId = other.id;
		await save({...TAG, tag: 'OTH'}, member.token);
		await wear(other.id);
		guildId = first;
		await expireCooldown();
		await save(TAG);
		expect((await worn())?.tag).toBe('OTH');
	});

	test('leaving clears the tag, and it stays cleared', async () => {
		await save(TAG);
		await wear(guildId);
		await leaveGuild(harness, member.token, guildId);
		expect(await worn()).toBeNull();
		expect(await tags.getSelection(createUserID(BigInt(member.userId)))).toBeNull();
	});

	test.each(['members', 'bans'] as const)('kick and ban clear the tag (%s)', async (kind) => {
		await save(TAG);
		await wear(guildId);
		const request = createBuilder(harness, owner.token);
		const path = `/guilds/${guildId}/${kind}/${member.userId}`;
		const {response} = await (kind === 'members' ? request.delete(path) : request.put(path).body({})).executeRaw();
		expect(response.status).toBeLessThan(300);
		expect(await worn()).toBeNull();
	});

	test('deleting the guild clears the tag', async () => {
		await save(TAG);
		await wear(guildId);
		await createBuilder(harness, owner.token)
			.post(`/guilds/${guildId}/delete`)
			.body({password: owner.password})
			.executeRaw();
		await processRecordedGuildDeletions(worker);
		expect(await worn()).toBeNull();
		expect(await tags.getTag(createGuildID(BigInt(guildId)))).toBeNull();
	});

	test('the instance switch hides and restores tags', async () => {
		const admin = await createTestAccount(harness);
		await setUserACLs(harness, admin, ['admin:authenticate', 'instance:config:update']);
		const toggle = (enabled: boolean) =>
			createBuilder(harness, admin.token).put('/admin/soverix/guild-tags/enabled').body({enabled}).executeRaw();
		await save(TAG);
		await wear(guildId);
		expect((await toggle(false)).response.status).toBe(200);
		expect(await worn()).toBeNull();
		await toggle(true);
		expect((await worn())?.tag).toBe('ABC1');
	});

	test('staff can disable and restore a tag, with an audit entry and no cooldown', async () => {
		const admin = await createTestAccount(harness);
		await setUserACLs(harness, admin, ['admin:authenticate', 'guild:update:settings', 'audit_log:view']);
		const act = (disabled: boolean) =>
			createBuilder(harness, admin.token)
				.put(`/admin/soverix/guild-tags/guilds/${guildId}`)
				.body({disabled, reason: 'test'})
				.executeRaw();
		await save(TAG);
		await wear(guildId);
		expect((await act(true)).response.status).toBe(200);
		expect(await worn()).toBeNull();
		expect((await save({...TAG, tag: 'NEW'})).text).toContain('SOVERIX_GUILD_TAG_STAFF_DISABLED');
		expect((await wear(guildId)).response.status).toBe(404);
		expect((await act(false)).response.status).toBe(200);
		expect((await worn())?.tag).toBe('ABC1');
		const {text} = await createBuilder(harness, admin.token).get('/admin/audit-logs').executeRaw();
		expect(text).toContain('soverix_disable_guild_tag');
		expect(text).toContain('soverix_restore_guild_tag');
		expect((await save({...TAG, tag: 'NEW'})).response.status).toBe(200);
	});

	test('staff can give a guild a reserved tag, and only that guild keeps it', async () => {
		const admin = await createTestAccount(harness);
		const assign = (guild: string, tag = 'SVRX') =>
			createBuilder(harness, admin.token)
				.put(`/admin/soverix/guild-tags/guilds/${guild}/tag`)
				.body({tag, badge: 'crown', color: 1})
				.executeRaw();
		expect((await assign(guildId)).response.status).toBe(403);
		await setUserACLs(harness, admin, ['admin:authenticate', 'guild:update:settings']);
		expect((await assign('1')).response.status).toBe(404);
		expect((await assign(guildId, 'TOOLONG')).response.status).toBe(400);
		await save(TAG);
		await wear(guildId);
		await save({...TAG, tag: 'NEW'});
		expect((await assign(guildId)).response.status).toBe(200);
		expect((await worn())?.tag).toBe('SVRX');
		await expireCooldown();
		expect((await save({...TAG, tag: 'SVRX', color: 9})).response.status).toBe(200);
		await expireCooldown();
		expect((await save({...TAG, tag: 'SOVX'})).text).toContain('SOVERIX_GUILD_TAG_BLOCKED');
		expect((await save({...TAG, tag: 'SVRX', enabled: false})).response.status).toBe(200);
		await expireCooldown();
		expect((await save({...TAG, tag: 'SVRX'})).response.status).toBe(200);
		const other = await createBuilder<{id: string}>(harness, member.token)
			.post('/guilds')
			.body({name: 'Other'})
			.execute();
		guildId = other.id;
		expect((await save({...TAG, tag: 'SVRX'}, member.token)).text).toContain('SOVERIX_GUILD_TAG_BLOCKED');
	});

	test('normal tags can repeat, a reserved tag belongs to one guild at a time', async () => {
		const admin = await createTestAccount(harness);
		await setUserACLs(harness, admin, ['admin:authenticate', 'guild:update:settings']);
		const path = (guild: string) => `/admin/soverix/guild-tags/guilds/${guild}`;
		const assign = (guild: string, tag: string) =>
			createBuilder(harness, admin.token)
				.put(`${path(guild)}/tag`)
				.body({tag, badge: 'crown', color: 1})
				.executeRaw();
		const takeBack = (guild: string) =>
			createBuilder(harness, admin.token)
				.delete(`${path(guild)}/tag`)
				.executeRaw();
		const restore = (guild: string, disabled: boolean) =>
			createBuilder(harness, admin.token).put(path(guild)).body({disabled}).executeRaw();
		const first = guildId;
		const other = await createBuilder<{id: string}>(harness, member.token)
			.post('/guilds')
			.body({name: 'Other'})
			.execute();
		await save(TAG);
		guildId = other.id;
		expect((await save(TAG, member.token)).response.status).toBe(200);
		expect((await assign(first, 'ABC1')).response.status).toBe(200);
		expect((await takeBack(first)).response.status).toBe(404);

		expect((await assign(first, 'SVRX')).response.status).toBe(200);
		expect((await assign(first, 'SVRX')).response.status).toBe(200);
		for (const tag of ['SVRX', '5VRX']) {
			const {response, text} = await assign(other.id, tag);
			expect(response.status).toBe(409);
			expect(text).toContain(first);
		}
		await wear(first);
		expect((await worn())?.tag).toBe('SVRX');
		expect((await takeBack(first)).response.status).toBe(200);
		expect(await worn()).toBeNull();
		expect((await assign(other.id, 'SVRX')).response.status).toBe(200);
		guildId = first;
		expect((await save({...TAG, tag: 'SVRX'})).text).toContain('SOVERIX_GUILD_TAG_BLOCKED');
		expect((await assign(other.id, 'ABC1')).response.status).toBe(200);
		expect((await assign(first, 'SVRX')).response.status).toBe(200);

		await tags.addBlocked('ABC1', 'exact');
		expect((await assign(first, 'ABC1')).response.status).toBe(409);
		expect((await restore(other.id, true)).response.status).toBe(200);
		expect((await assign(first, 'ABC1')).response.status).toBe(200);
		expect((await restore(other.id, false)).response.status).toBe(409);
	});

	test('two staff members cannot give the same reserved tag to two guilds at once', async () => {
		const admin = await createTestAccount(harness);
		await setUserACLs(harness, admin, ['admin:authenticate', 'guild:update:settings']);
		const other = await createBuilder<{id: string}>(harness, member.token)
			.post('/guilds')
			.body({name: 'Other'})
			.execute();
		const results = await Promise.all(
			[guildId, other.id].map((guild) =>
				createBuilder(harness, admin.token)
					.put(`/admin/soverix/guild-tags/guilds/${guild}/tag`)
					.body({tag: 'SVRX', badge: 'crown', color: 1})
					.executeRaw(),
			),
		);
		expect(results.map(({response}) => response.status).sort()).toEqual([200, 409]);
	});

	test('admin routes need their ACL', async () => {
		const path = '/admin/soverix/guild-tags';
		expect((await createBuilder(harness, member.token).get(path).executeRaw()).response.status).toBe(403);
		const admin = await createTestAccount(harness);
		await setUserACLs(harness, admin, ['admin:authenticate', 'instance:config:view']);
		const {response, text} = await createBuilder(harness, admin.token).get(path).executeRaw();
		expect(response.status).toBe(200);
		expect(text).toContain('SVRX');
		const denied = await createBuilder(harness, admin.token).put(`${path}/enabled`).body({enabled: false}).executeRaw();
		expect(denied.response.status).toBe(403);
	});

	test('a removed reserved entry stays removed', async () => {
		await tags.listBlocklist();
		await tags.removeBlocked('DEV');
		expect((await tags.listBlocklist()).map((entry) => entry.phrase)).not.toContain('DEV');
	});

	test('the card works for outsiders', async () => {
		const outsider = await createTestAccount(harness);
		const card = () => createBuilder(harness, outsider.token).get(`/soverix/guild-tags/${guildId}`).executeRaw();
		expect((await card()).response.status).toBe(404);
		await save(TAG);
		const {response, json} = (await card()) as unknown as {
			response: Response;
			json: {guild: {id: string; member_count: number; discoverable: boolean}};
		};
		expect(response.status).toBe(200);
		expect(json.guild).toMatchObject({id: guildId, member_count: 2, discoverable: false});
	});

	test('a hidden profile shows no tag', async () => {
		await save(TAG);
		await wear(guildId);
		await runJobs();
		const user = (await getUserRepository().findUnique(createUserID(BigInt(member.userId))))!;
		const {mapUserToPartialResponse} = await import('@app/api/user/UserMappers');
		expect(mapUserToPartialResponse(user).soverix_guild_tag?.tag).toBe('ABC1');
		await createBuilder(harness, '')
			.patch(`/test/users/${member.userId}/flags`)
			.body({flags: UserFlags.DELETED.toString()})
			.execute();
		const deleted = (await getUserRepository().findUnique(createUserID(BigInt(member.userId))))!;
		expect(mapUserToPartialResponse(deleted).soverix_guild_tag).toBeNull();
	});

	describe('pixel icons', () => {
		const base = '/admin/soverix/guild-tags';
		let admin: TestAccount;
		const call = async <T>(method: 'post' | 'patch' | 'delete', path: string, body?: unknown) => {
			const request = createBuilder<T>(harness, admin.token)[method](`${base}${path}`);
			const {response, json} = await (body === undefined ? request : request.body(body)).executeRaw();
			return {status: response.status, json: json as T};
		};
		const library = async () =>
			(
				await createBuilder<{categories: Array<SoverixGuildTagIconCategory>}>(harness, member.token)
					.get('/soverix/guild-tags/icons')
					.execute()
			).categories;
		const addCategory = async (name: string) => (await call<{id: string}>('post', '/icon-categories', {name})).json.id;
		const addSword = async () => {
			const category = await addCategory('Gaming');
			await call('post', '/icons', {category_id: category, icons: [{name: 'Iron Sword', image: getPngDataUrl()}]});
			const icon = (await library())[0]!.icons[0]!;
			await call('post', `/icons/${icon.id}/variants`, {variants: [{name: 'Red', image: getPngDataUrl()}]});
			return {category, icon: (await library())[0]!.icons[0]!};
		};

		beforeEach(async () => {
			admin = await createTestAccount(harness);
			await setUserACLs(harness, admin, ['admin:authenticate', 'instance:config:update', 'guild:update:settings']);
		});

		test('staff builds the library and a guild wears a color variant', async () => {
			const {icon} = await addSword();
			expect(icon.name).toBe('Iron Sword');
			expect(icon.variants.map(({name}) => name)).toEqual(['Default', 'Red']);
			expect(new Set(icon.variants.map(({badge}) => badge)).size).toBe(2);
			const {badge, image_url: url} = icon.variants[1]!;
			const [, id, hash] = badge.split(':');
			expect(url.endsWith(`/custom-badges/${id}/${hash}.png`)).toBe(true);
			expect((await save({...TAG, badge})).response.status).toBe(200);
			await wear(guildId);
			expect(await worn()).toMatchObject({badge});
		});

		test('an unknown icon is refused, for the guild and for staff', async () => {
			for (const badge of ['px:1:deadbeef', 'px:1', 'px:1:../../x', 'nope']) {
				expect((await save({...TAG, badge})).response.status).toBeGreaterThanOrEqual(400);
			}
			const {response} = await createBuilder(harness, admin.token)
				.put(`${base}/guilds/${guildId}/tag`)
				.body({tag: 'ABC', badge: 'px:1:deadbeef', color: 1})
				.executeRaw();
			expect(response.status).toBe(404);
		});

		test('deleting a variant moves guilds to the default one, deleting the icon to the star', async () => {
			const {icon} = await addSword();
			const [first, red] = icon.variants;
			await save({...TAG, badge: red!.badge});
			await wear(guildId);
			expect((await call<{guilds: number}>('delete', `/icons/${icon.id}/variants/${red!.id}`)).json.guilds).toBe(1);
			expect(await worn()).toMatchObject({badge: first!.badge});
			expect((await call('delete', `/icons/${icon.id}/variants/${first!.id}`)).status).toBe(404);
			expect((await call('delete', `/icons/${icon.id}`)).status).toBe(200);
			expect(await worn()).toMatchObject({tag: 'ABC1', badge: 'star'});
			expect((await library())[0]!.icons).toEqual([]);
		});

		test('categories can be renamed, ordered, filled, and deleted only when empty', async () => {
			const {category, icon} = await addSword();
			const party = await addCategory('Party');
			await call('patch', `/icon-categories/${party}`, {name: 'Streaming', move: 'up'});
			expect((await library()).map(({name}) => name)).toEqual(['Streaming', 'Gaming']);
			expect((await call('delete', `/icon-categories/${category}`)).status).toBe(409);
			await call('patch', `/icons/${icon.id}`, {name: 'Steel Sword', category_id: party});
			expect((await library())[0]!.icons.map(({name}) => name)).toEqual(['Steel Sword']);
			expect((await call('delete', `/icon-categories/${category}`)).status).toBe(200);
			expect(await library()).toHaveLength(1);
		});

		test('another color can become the default', async () => {
			const {icon} = await addSword();
			await call('patch', `/icons/${icon.id}/variants/${icon.variants[1]!.id}`, {make_default: true, name: 'Ruby'});
			expect((await library())[0]!.icons[0]!.variants.map(({name}) => name)).toEqual(['Ruby', 'Default']);
		});

		test('a file that is not a still PNG is skipped, the others are added', async () => {
			const {json, status} = await call<{added: number; rejected: Array<string>}>('post', '/icons', {
				category_id: await addCategory('Gaming'),
				icons: [
					{name: 'Good', image: getPngDataUrl()},
					{name: 'Moving', image: getGifDataUrl()},
					{name: 'Broken', image: 'data:image/png;base64,AAAA'},
				],
			});
			expect(status).toBe(200);
			expect(json).toEqual({added: 1, rejected: ['Moving', 'Broken']});
		});

		test('only staff with the config permission can change icons', async () => {
			await setUserACLs(harness, admin, ['admin:authenticate', 'guild:update:settings']);
			expect((await call('post', '/icon-categories', {name: 'Gaming'})).status).toBe(403);
		});
	});
});
