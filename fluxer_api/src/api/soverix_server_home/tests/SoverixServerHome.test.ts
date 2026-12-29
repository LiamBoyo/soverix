// SPDX-License-Identifier: AGPL-3.0-or-later

import type {TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createTestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createChannelID, createGuildID, createRoleID, createUserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import {setGuildFeatures} from '@app/api/channel/tests/AnnouncementTestUtils';
import {createPermissionOverwrite} from '@app/api/channel/tests/ChannelTestUtils';
import {getGifDataUrl, getPngDataUrl} from '@app/api/emoji/tests/EmojiTestUtils';
import {
	acceptInvite,
	addMemberRole,
	createChannel,
	createChannelInvite,
	createGuild,
	createRole,
	leaveGuild,
	setupTestGuildWithMembers,
} from '@app/api/guild/tests/GuildTestUtils';
import {NoopPurgeQueue} from '@app/api/infrastructure/CachePurgeQueue';
import {sendMessage} from '@app/api/message/tests/MessageTestUtils';
import {phraseBlocklistCache} from '@app/api/middleware/PhraseBlocklistCache';
import {
	getAssetDeletionQueue,
	getChannelRepository,
	getEntityAssetService,
	getGuildRepository,
	getUserRepository,
} from '@app/api/middleware/ServiceSingletons';
import {urlBlocklistCache} from '@app/api/middleware/UrlBlocklistCache';
import {Channel} from '@app/api/models/Channel';
import {soverixAutoRoleRepository as autoRoles} from '@app/api/soverix_automation/SoverixAutoRoleRepository';
import {settleSoverixLevelHooks} from '@app/api/soverix_levels/SoverixLevelHooks';
import {MemorySoverixLevelHotStore, setSoverixLevelHotStore} from '@app/api/soverix_levels/SoverixLevelHotStore';
import {soverixLevelRepository as levels} from '@app/api/soverix_levels/SoverixLevelRepository';
import {
	adjustSoverixXp,
	clearSoverixLevelConfigCache,
	setSoverixLevelExclusion,
	setSoverixLevelMode,
	setSoverixLevelTuning,
	updateOwnSoverixLevelSettings,
} from '@app/api/soverix_levels/SoverixLevelService';
import {collectSoverixUserData} from '@app/api/soverix_levels/SoverixUserDataExport';
import {countSoverixHomeActivity} from '@app/api/soverix_server_home/SoverixServerHomeActivity';
import {onSoverixHomeGuildDeleted} from '@app/api/soverix_server_home/SoverixServerHomeHooks';
import {soverixServerHomeRepository as homes} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {createTestWorkerHelpers} from '@app/api/test/SyncTaskWorkerService';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {setPendingDeletionAt} from '@app/api/user/tests/UserTestUtils';
import processAssetDeletionQueue from '@app/api/worker/tasks/ProcessAssetDeletionQueue';
import {clearWorkerDependencies, setWorkerDependenciesForTest} from '@app/api/worker/WorkerContext';
import {ChannelTypes, Permissions} from '@fluxer/constants/src/ChannelConstants';
import {GuildFeatures} from '@fluxer/constants/src/GuildConstants';
import {SOVERIX_LEVEL_DEFAULT_TUNING} from '@fluxer/constants/src/SoverixLevelConstants';
import type {SoverixHomeSite} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {UserFlags} from '@fluxer/constants/src/UserConstants';
import type {
	SoverixHomeNewcomersResponse,
	SoverixHomePrivacyResponse,
	SoverixHomeRankingResponse,
	SoverixHomeResponse,
	SoverixHomeSettingsResponse,
	SoverixHomeUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

const DAY = 24 * 60 * 60_000;
const VIEW = Permissions.VIEW_CHANNEL.toString();
const LINK = {label: 'Site', url: 'https://soverix.chat/', channel_id: null};

describe('Soverix server home', () => {
	let harness: ApiTestHarness;
	let store: MemorySoverixLevelHotStore;
	let owner: TestAccount;
	let members: Array<TestAccount>;
	let guildId: string;
	let chatId: string;

	const gid = () => createGuildID(BigInt(guildId));
	const uid = ({userId}: TestAccount) => createUserID(BigInt(userId));
	const base = () => `/guilds/${guildId}/soverix-home`;
	const raw = (account: TestAccount, path: string) => createBuilder(harness, account.token).get(path).executeRaw();
	const home = (account = members[0]!) =>
		createBuilder<SoverixHomeResponse>(harness, account.token).get(base()).execute();
	const settings = () =>
		createBuilder<SoverixHomeSettingsResponse>(harness, owner.token).get(`${base()}/settings`).execute();
	const save = (body: SoverixHomeUpdateBody, account = owner) =>
		createBuilder(harness, account.token).put(`${base()}/settings`).body(body).executeRaw();
	const saved = async (body: SoverixHomeUpdateBody) => {
		const {response, json} = await save(body);
		expect(response.status).toBe(200);
		return json as SoverixHomeSettingsResponse;
	};
	const refused = async (body: SoverixHomeUpdateBody, code: string) => {
		const {response, text} = await save(body);
		expect(response.status).toBeGreaterThanOrEqual(400);
		expect(text).toContain(code);
	};
	const ranking = (account = members[0]!) =>
		createBuilder<SoverixHomeRankingResponse>(harness, account.token).get(`${base()}/blocks/ranking`).execute();
	const newcomers = (account = members[0]!) =>
		createBuilder<SoverixHomeNewcomersResponse>(harness, account.token).get(`${base()}/blocks/newcomers`).execute();
	const ready = async (account?: TestAccount) => {
		const result = await ranking(account);
		if (result.state !== 'ready') throw new Error(`The ranking is ${result.state}`);
		return result;
	};
	const newcomerIds = async (account?: TestAccount) => {
		const result = await newcomers(account);
		if (result.state !== 'ready') throw new Error('locked');
		return result.members.map(({user}) => user.id);
	};
	/** Global XP, so that LevelUP lists the member. */
	const list = (account: TestAccount) =>
		adjustSoverixXp({actorId: uid(owner), userId: uid(account), delta: 10, reason: 'test'});
	const active = async (account: TestAccount, xp: number, channel = chatId) => {
		await countSoverixHomeActivity(gid(), createChannelID(BigInt(channel)), [{userId: account.userId, xp}], Date.now());
	};
	/** 100, 90, 80, ... in the order of the members. */
	const everyoneActive = async (count = members.length) => {
		for (const [index, member] of members.slice(0, count).entries()) {
			await list(member);
			await active(member, 100 - index * 10);
		}
	};
	const role = async (name: string, permissions = '0') =>
		(await createRole(harness, owner.token, guildId, {name, permissions})).id;
	const give = (account: TestAccount, roleId: string) =>
		addMemberRole(harness, owner.token, guildId, account.userId, roleId);
	const overwrite = (channelId: string, id: string, allow: string, deny: string) =>
		createPermissionOverwrite(harness, owner.token, channelId, id, {type: 0, allow, deny});
	/** Every channel of the community is closed, except for this role. */
	const openOnlyFor = async (roleId: string) => {
		for (const channel of await getChannelRepository().channelData.listGuildChannels(gid(), 'enrolled')) {
			await overwrite(channel.id.toString(), guildId, '0', VIEW);
			await overwrite(channel.id.toString(), roleId, VIEW, '0');
		}
	};
	const join = async () => {
		const account = await createTestAccount(harness);
		const invite = await createChannelInvite(harness, owner.token, chatId);
		await acceptInvite(harness, account.token, invite.code);
		return account;
	};

	beforeEach(async () => {
		harness = await createApiTestHarness();
		store = new MemorySoverixLevelHotStore();
		setSoverixLevelHotStore(store);
		clearSoverixLevelConfigCache();
		await setSoverixLevelTuning({...SOVERIX_LEVEL_DEFAULT_TUNING, min_account_age_days: 0, min_guild_age_days: 0});
		await setSoverixLevelMode('on');
		await homes.setEnabled(true);
		const setup = await setupTestGuildWithMembers(harness, 6);
		owner = setup.owner;
		members = setup.members;
		guildId = setup.guild.id;
		chatId = (await createChannel(harness, owner.token, guildId, 'chat')).id;
		await saved({enabled: true});
	});
	afterEach(async () => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		setSoverixLevelHotStore(null);
		clearSoverixLevelConfigCache();
		await harness?.shutdown();
	});

	describe('page and settings', () => {
		test('refuses everything while the instance has it turned off', async () => {
			await homes.setEnabled(false);
			for (const path of ['', '/settings', '/blocks/ranking', '/blocks/newcomers']) {
				const {response, text} = await raw(owner, base() + path);
				expect(response.status).toBe(403);
				expect(text).toContain('SOVERIX_HOME_DISABLED');
			}
			await refused({enabled: true}, 'SOVERIX_HOME_DISABLED');
		});

		test('is off until the community turns it on, and has every block then', async () => {
			await homes.delete(gid());
			expect(await home()).toEqual({enabled: false, open_on_join: false, blocks: [], cover: null});
			expect((await raw(members[0]!, `${base()}/blocks/ranking`)).response.status).toBe(404);
			expect(await settings()).toMatchObject({enabled: false, open_on_join: true, base_role_id: null});
			await saved({enabled: true});
			// The empty notice and the empty list of links are not shown.
			expect(await home()).toEqual({
				enabled: true,
				open_on_join: true,
				blocks: [{type: 'hero'}, {type: 'ranking'}, {type: 'newcomers'}],
				cover: null,
			});
		});

		test('is only for members, and the settings only for managers', async () => {
			const stranger = await createTestAccount(harness);
			for (const path of ['', '/blocks/ranking', '/blocks/newcomers']) {
				expect((await raw(stranger, base() + path)).response.status).toBe(403);
			}
			// Upstream answers here as if there were no such community.
			expect((await raw(stranger, `${base()}/settings`)).response.status).toBe(404);
			expect((await raw(members[0]!, `${base()}/settings`)).response.status).toBe(403);
			expect((await save({enabled: false}, members[0]!)).response.status).toBe(403);
			await give(members[0]!, await role('Manager', Permissions.MANAGE_GUILD.toString()));
			expect((await save({open_on_join: false}, members[0]!)).response.status).toBe(200);
			expect((await home()).open_on_join).toBe(false);
		});

		test('keeps the order, and what a request does not mention', async () => {
			await saved({blocks: [{type: 'notice', enabled: true, text: 'Hello'}]});
			const after = await saved({
				blocks: [
					{type: 'links', enabled: true, links: [LINK]},
					{type: 'hero', enabled: false},
					{type: 'notice', enabled: true},
				],
			});
			expect(after.blocks).toEqual([
				{type: 'links', enabled: true, links: [LINK]},
				{type: 'hero', enabled: false},
				{type: 'notice', enabled: true, text: 'Hello'},
				{type: 'ranking', enabled: true},
				{type: 'newcomers', enabled: true},
				{type: 'team', enabled: false, team: []},
				{type: 'contact', enabled: false, email: null, profiles: []},
			]);
			expect((await home()).blocks.map(({type}) => type)).toEqual(['links', 'notice', 'ranking', 'newcomers']);
			const twice = {type: 'hero' as const, enabled: true};
			expect((await save({blocks: [twice, twice]})).response.status).toBe(400);
		});

		test('never loses a block of a newer version', async () => {
			const row = (await homes.get(gid()))!;
			const future = {type: 'events', enabled: true, config: {upcoming: 3}};
			await homes.upsert({...row, blocks: JSON.stringify([future, {type: 'hero', enabled: true}])});
			const after = await saved({blocks: [{type: 'hero', enabled: false}]});
			// Kinds that are newer than the page start turned off.
			expect(after.blocks.map(({type, enabled}) => [type, enabled])).toEqual([
				['hero', false],
				['notice', false],
				['ranking', false],
				['newcomers', false],
				['links', false],
				['team', false],
				['contact', false],
			]);
			expect(JSON.parse((await homes.get(gid()))!.blocks)).toContainEqual(future);
		});

		test('writes changes to the audit log, and nothing when nothing changed', async () => {
			const entries = async () =>
				(
					await createBuilder<{audit_log_entries: Array<{changes?: Array<{key: string; new_value?: unknown}>}>}>(
						harness,
						owner.token,
					)
						.get(`/guilds/${guildId}/audit-logs`)
						.execute()
				).audit_log_entries.flatMap(({changes}) => changes ?? []);
			await saved({blocks: [{type: 'notice', enabled: true, text: 'Read the rules'}]});
			const logged = await entries();
			expect(logged).toContainEqual(expect.objectContaining({key: 'soverix_home_notice', new_value: 'Read the rules'}));
			expect(logged).toContainEqual(expect.objectContaining({key: 'soverix_home_enabled', new_value: true}));
			await saved({enabled: true});
			expect(await entries()).toHaveLength(logged.length);
		});
	});

	describe('cover', () => {
		/** Only the header tells the size, and that is what the media service of the tests reads. */
		const png = (width: number, extra = '') => {
			const bytes = Buffer.from(getPngDataUrl().split(',')[1]!, 'base64');
			bytes.writeUInt32BE(width, 16);
			bytes.writeUInt32BE(480, 20);
			return `data:image/png;base64,${Buffer.concat([bytes, Buffer.from(extra)]).toString('base64')}`;
		};
		const put = (image: string, account = owner) =>
			createBuilder(harness, account.token).put(`${base()}/cover`).body({image}).executeRaw();
		const uploaded = async (image: string) => {
			const {response, json} = await put(image);
			expect(response.status).toBe(200);
			return (json as SoverixHomeSettingsResponse).cover!;
		};
		const remove = (account = owner) => createBuilder(harness, account.token).delete(`${base()}/cover`).executeRaw();
		const queued = async () =>
			(await getAssetDeletionQueue().getBatch(100)).map(({s3Key, reason}) => ({s3Key, reason}));
		const keyOf = ({id, hash}: {id: string; hash: string}) => `banners/${id}/${hash.replace(/^a_/, '')}`;

		test('shows the image to members, and the banner again when it is removed', async () => {
			expect((await home()).cover).toBeNull();
			const cover = await uploaded(png(1920));
			expect((await home()).cover).toEqual(cover);
			expect((await settings()).cover).toEqual(cover);
			expect(await queued()).toEqual([]);
			expect((await remove()).response.status).toBe(200);
			expect((await home()).cover).toBeNull();
			expect(await queued()).toEqual([{s3Key: keyOf(cover), reason: 'soverix_home_cover_removed'}]);
			expect((await remove()).response.status).toBe(200);
			expect(await queued()).toEqual([]);
		});

		test('removes the old file on replacing, even when the same file comes again', async () => {
			const first = await uploaded(png(1920));
			const second = await uploaded(png(1920));
			expect(second.hash).toBe(first.hash);
			expect(second.id).not.toBe(first.id);
			expect(await queued()).toEqual([{s3Key: keyOf(first), reason: 'soverix_home_cover_replaced'}]);
		});

		test('has the old file deleted from the storage, and keeps the new one', async () => {
			const first = await uploaded(png(1920));
			const second = await uploaded(png(1920));
			const stored = (cover: {id: string; hash: string}) =>
				harness.storageService.hasObject(Config.s3.buckets.cdn, keyOf(cover));
			expect([stored(first), stored(second)]).toEqual([true, true]);
			const runWorker = async () => {
				setWorkerDependenciesForTest({
					assetDeletionQueue: getAssetDeletionQueue(),
					purgeQueue: new NoopPurgeQueue(),
					storageService: harness.storageService,
					guildRepository: getGuildRepository(),
					userRepository: getUserRepository(),
				});
				try {
					await processAssetDeletionQueue({}, createTestWorkerHelpers());
				} finally {
					clearWorkerDependencies();
				}
			};
			await runWorker();
			expect([stored(first), stored(second)]).toEqual([false, true]);
			await remove();
			await runWorker();
			expect(stored(second)).toBe(false);
		});

		test('is not sent while the block is off', async () => {
			await uploaded(png(1920));
			await saved({blocks: [{type: 'hero', enabled: false}]});
			expect((await home()).cover).toBeNull();
			expect((await settings()).cover).not.toBeNull();
		});

		test('marks an animated image', async () => {
			expect((await uploaded(png(960, 'acTL'))).hash).toMatch(/^a_/);
		});

		test('takes the listed formats up to the size, and wide images only', async () => {
			const rollback = vi.spyOn(getEntityAssetService(), 'rollbackAssetUpload');
			for (const image of [
				png(959),
				getGifDataUrl(),
				`data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="480"/>').toString('base64')}`,
				png(1920, 'x'.repeat(8 * 1024 * 1024)),
				'data:image/png;base64,bm90IGFuIGltYWdl',
			]) {
				const {response, text} = await put(image);
				expect(response.status).toBe(400);
				expect(text).toContain('SOVERIX_HOME_COVER_UNUSABLE');
			}
			expect(rollback).toHaveBeenCalled();
			expect((await settings()).cover).toBeNull();
			await uploaded(png(960));
		});

		test('leaves the old image alone when the new one cannot be stored', async () => {
			const cover = await uploaded(png(1920));
			const rollback = vi.spyOn(getEntityAssetService(), 'rollbackAssetUpload');
			vi.spyOn(homes, 'upsertCover').mockRejectedValueOnce(new Error('down'));
			expect((await put(png(1000))).response.status).toBe(500);
			expect(rollback).toHaveBeenCalledTimes(1);
			expect((await settings()).cover).toEqual(cover);
			expect(await queued()).toEqual([]);
		});

		test('is for managers only, and not while the instance has home pages turned off', async () => {
			expect((await put(png(1920), members[0]!)).response.status).toBe(403);
			expect((await remove(members[0]!)).response.status).toBe(403);
			await homes.setEnabled(false);
			expect((await put(png(1920))).response.status).toBe(403);
			expect((await remove()).response.status).toBe(403);
		});

		test('is in the audit log', async () => {
			const cover = await uploaded(png(1920));
			await remove();
			const {audit_log_entries: entries} = await createBuilder<{
				audit_log_entries: Array<{changes?: Array<{key: string; old_value?: unknown; new_value?: unknown}>}>;
			}>(harness, owner.token)
				.get(`/guilds/${guildId}/audit-logs`)
				.execute();
			const changes = entries.flatMap((entry) => entry.changes ?? []).filter(({key}) => key === 'soverix_home_cover');
			const value = `${cover.id}/${cover.hash}`;
			expect(changes).toHaveLength(2);
			expect(changes).toContainEqual(expect.objectContaining({new_value: value}));
			expect(changes).toContainEqual(expect.objectContaining({old_value: value}));
		});

		test('goes with the community, whether or not it has a home page row', async () => {
			const cover = await uploaded(png(1920));
			await homes.delete(gid());
			await onSoverixHomeGuildDeleted(gid());
			expect(await homes.getCover(gid())).toBeNull();
			expect(await queued()).toEqual([{s3Key: keyOf(cover), reason: 'soverix_home_guild_deleted'}]);
		});

		test('is not kept when the community is deleted during the upload', async () => {
			const service = getEntityAssetService();
			const prepare = service.prepareAssetUpload.bind(service);
			vi.spyOn(service, 'prepareAssetUpload').mockImplementationOnce(async (params) => {
				const prepared = await prepare(params);
				vi.spyOn(getGuildRepository(), 'findUnique').mockResolvedValueOnce(null);
				return prepared;
			});
			expect((await put(png(1920))).response.status).toBe(404);
			expect(await homes.getCover(gid())).toBeNull();
		});
	});

	describe('notice and links', () => {
		const notice = (text: string) => ({blocks: [{type: 'notice' as const, enabled: true, text}]});
		const links = (...list: Array<{label: string; url: string | null; channel_id: string | null}>) => ({
			blocks: [{type: 'links' as const, enabled: true, links: list}],
		});

		test('allows https links only', async () => {
			await saved(notice('**Hi** https://soverix.chat and [the rules](https://soverix.chat/rules), note: read them'));
			for (const text of [
				'http://soverix.chat',
				'HTTP://soverix.chat',
				'[rules](http://soverix.chat)',
				'soverix://channels/1',
				'ftp://example.com/file',
				'<http://soverix.chat>',
				'`http://soverix.chat`',
				'<somebody@example.com>',
				'<+3612345678>',
				'[app](soverix:channels)',
				'[write](mailto:somebody@example.com)',
			]) {
				await refused(notice(text), 'SOVERIX_HOME_LINK_NOT_HTTPS');
			}
			for (const url of [
				'http://soverix.chat',
				'javascript:alert(1)',
				'soverix.chat',
				'//soverix.chat',
				'data:text/html,hi',
				'https://bank.com@evil.example',
				'https://',
			]) {
				await refused(links({...LINK, url}), 'SOVERIX_HOME_LINK_NOT_HTTPS');
			}
			expect((await settings()).blocks.find(({type}) => type === 'links')?.links).toEqual([]);
		});

		test('needs exactly one target for a link', async () => {
			expect((await save(links({label: 'x', url: null, channel_id: null}))).response.status).toBe(400);
			expect((await save(links({...LINK, channel_id: chatId}))).response.status).toBe(400);
			expect((await save(links({...LINK, label: ' '}))).response.status).toBe(400);
			expect((await save(links(...Array.from({length: 9}, () => LINK)))).response.status).toBe(400);
		});

		test('runs through the phrase bans and the blocked sites', async () => {
			phraseBlocklistCache.add('forbidden words');
			urlBlocklistCache.addDomain('evil.example', true);
			await refused(notice('Some FORBIDDEN words here'), 'CONTENT_BLOCKED');
			await refused(links({...LINK, label: 'forbidden words'}), 'CONTENT_BLOCKED');
			await refused(notice('https://www.evil.example/x'), 'CONTENT_BLOCKED');
			await refused(links({...LINK, url: 'https://www.evil.example/x'}), 'CONTENT_BLOCKED');
		});

		test('hides what was forbidden later, and tells the managers', async () => {
			await saved({
				blocks: [
					{type: 'notice', enabled: true, text: 'later forbidden'},
					{type: 'links', enabled: true, links: [LINK, {...LINK, url: 'https://later.example/'}]},
				],
			});
			phraseBlocklistCache.add('later forbidden');
			urlBlocklistCache.addDomain('later.example', true);
			const {blocks} = await home();
			expect(blocks.some(({type}) => type === 'notice')).toBe(false);
			expect(blocks.find(({type}) => type === 'links')?.links).toEqual([LINK]);
			const {warnings} = await settings();
			expect(warnings).toContainEqual({code: 'content_blocked', type: 'notice'});
			expect(warnings).toContainEqual({code: 'content_blocked', type: 'links'});
		});

		test('shows a channel link only to who can see the channel', async () => {
			const staffId = (await createChannel(harness, owner.token, guildId, 'staff')).id;
			await overwrite(staffId, guildId, '0', VIEW);
			const toStaff = {label: 'Staff', url: null, channel_id: staffId};
			const after = await saved(links(toStaff, {label: 'Chat', url: null, channel_id: chatId}));
			expect(after.warnings).toContainEqual({code: 'link_hidden', channel_id: staffId});
			const shown = async (account: TestAccount) =>
				(await home(account)).blocks.find(({type}) => type === 'links')?.links?.map(({label}) => label);
			expect(await shown(owner)).toEqual(['Staff', 'Chat']);
			expect(await shown(members[0]!)).toEqual(['Chat']);

			const manager = await role('Manager', Permissions.MANAGE_GUILD.toString());
			await give(members[1]!, manager);
			// The manager may keep a link that somebody else set, but cannot find out about hidden channels.
			expect((await save(links(toStaff), members[1]!)).response.status).toBe(200);
			await saved(links());
			for (const id of [staffId, '123456789']) {
				const {response, text} = await save(links({...toStaff, channel_id: id}), members[1]!);
				expect(response.status).toBe(400);
				expect(text).toContain('SOVERIX_HOME_CHANNEL_UNAVAILABLE');
			}
		});
	});

	describe('contact', () => {
		const contact = (part: {email?: string | null; profiles?: Array<{site: SoverixHomeSite; url: string}>}) => ({
			blocks: [{type: 'contact' as const, enabled: true, ...part}],
		});
		const shown = async (account?: TestAccount) =>
			(await home(account)).blocks.find(({type}) => type === 'contact') ?? null;
		const X = {site: 'twitter' as const, url: 'https://x.com/soverix'};

		test('is not there while it is empty, and everybody sees it, whatever the base role is', async () => {
			await saved(contact({}));
			expect(await shown()).toBeNull();
			await saved({...contact({email: ' hello@example.com ', profiles: [X]}), base_role_id: await role('Verified')});
			expect(await shown(members[0])).toEqual({type: 'contact', email: 'hello@example.com', profiles: [X]});
			// An older client does not know the fields.
			await saved(contact({}));
			expect(await shown()).not.toBeNull();
			await saved(contact({email: ''}));
			expect(await shown()).toEqual({type: 'contact', email: null, profiles: [X]});
		});

		test('takes real addresses only, up to ten, at the chosen site', async () => {
			for (const email of ['nobody', 'Name <a@example.com>', 'a@example.com?cc=b@example.com']) {
				await refused(contact({email}), 'INVALID_FORM_BODY');
			}
			await refused(contact({profiles: Array.from({length: 11}, () => X)}), 'INVALID_FORM_BODY');
			await refused(contact({profiles: [{...X, url: 'http://x.com/a'}]}), 'SOVERIX_HOME_LINK_NOT_HTTPS');
			for (const url of ['https://x.com.evil.example/a', 'https://bsky.app/a']) {
				await refused(contact({profiles: [{...X, url}]}), 'SOVERIX_HOME_PROFILE_OTHER_SITE');
			}
			expect(await shown()).toBeNull();
		});

		test('runs through the phrase bans and the blocked sites, also later', async () => {
			const site = {site: 'website' as const, url: 'https://later.example/'};
			await saved(contact({email: 'hello@later.example', profiles: [site, X]}));
			urlBlocklistCache.addDomain('later.example', true);
			phraseBlocklistCache.add('badword');
			expect(await shown()).toEqual({type: 'contact', email: null, profiles: [X]});
			expect((await settings()).warnings).toContainEqual({code: 'content_blocked', type: 'contact'});
			await refused(contact({email: 'hello@later.example'}), 'CONTENT_BLOCKED');
			await refused(contact({email: 'badword@example.com'}), 'CONTENT_BLOCKED');
			await refused(contact({profiles: [site]}), 'CONTENT_BLOCKED');
			await refused(contact({profiles: [{...X, url: 'https://x.com/badword'}]}), 'CONTENT_BLOCKED');
		});

		test('tells the audit log only that it changed', async () => {
			await saved(contact({email: 'hello@example.com', profiles: [X]}));
			const log = JSON.stringify(
				await createBuilder(harness, owner.token).get(`/guilds/${guildId}/audit-logs`).execute(),
			);
			expect(log).toContain('soverix_home_contact');
			expect(log).not.toContain('hello@example.com');
			expect(log).not.toContain('x.com/soverix');
		});
	});

	describe('ranking', () => {
		test('counts what LevelUP pays, and leaves the global XP alone', async () => {
			const say = async (account: TestAccount, content: string) => {
				await sendMessage(harness, account.token, chatId, content);
				await settleSoverixLevelHooks();
			};
			await say(members[0]!, 'hello everybody in here');
			await say(members[1]!, 'hi there, how are you doing');
			const total = (await levels.getLevel(uid(members[1]!)))!.total_xp;
			expect(total).toBeGreaterThan(0);
			expect(await store.homeActivityOf(guildId, members[1]!.userId)).toEqual([{day: expect.any(String), xp: total}]);
			expect(await store.homeActivityOf(guildId, members[0]!.userId)).toEqual([]);
		});

		test('ranks without telling the points', async () => {
			await everyoneActive();
			const result = await ready(members[1]!);
			expect(result.entries.map(({rank, user, share}) => [rank, user.id, share])).toEqual(
				members.map((member, index) => [index + 1, member.userId, 100 - index * 10]),
			);
			expect(result.own).toEqual({rank: 2, hidden: false});
			expect(Object.keys(result.entries[0]!).sort()).toEqual(['nick', 'rank', 'share', 'user']);
			expect((await ready(owner)).own).toBeNull();
		});

		test('says the same while too few are visible, whatever the reason', async () => {
			expect(await ranking()).toEqual({state: 'gathering'});
			await everyoneActive(4);
			expect(await ranking()).toEqual({state: 'gathering'});
			await everyoneActive(5);
			expect((await ranking()).state).toBe('ready');
			await updateOwnSoverixLevelSettings(uid(members[4]!), {show_on_leaderboard: false});
			for (const account of [owner, ...members]) expect(await ranking(account)).toEqual({state: 'gathering'});
		});

		test('leaves no trace of a hidden member, who still learns their own place', async () => {
			await everyoneActive();
			await updateOwnSoverixLevelSettings(uid(members[1]!), {show_on_leaderboard: false});
			const result = await ready(members[2]!);
			expect(result.entries.map(({rank, user}) => [rank, user.id])).toEqual(
				[0, 2, 3, 4, 5].map((member, index) => [index + 1, members[member]!.userId]),
			);
			expect(result.own).toEqual({rank: 2, hidden: false});
			expect((await ready(members[1]!)).own).toEqual({rank: 2, hidden: true});
		});

		test('drops excluded members and hidden profiles at once', async () => {
			await everyoneActive();
			await setSoverixLevelExclusion({actorId: uid(owner), userId: uid(members[0]!), excluded: true, reason: 'x'});
			const result = await ready(members[0]!);
			expect(result.entries.map(({user}) => user.id)).not.toContain(members[0]!.userId);
			expect(result.own).toBeNull();
			const user = (await getUserRepository().findUnique(uid(members[1]!)))!;
			await getUserRepository().patchUpsert(user.id, {flags: user.flags | UserFlags.PROFILE_HIDDEN});
			// Four are left.
			expect(await ranking()).toEqual({state: 'gathering'});
		});

		test('lists nobody when the leaderboard is lost', async () => {
			await everyoneActive();
			await store.clearLeaderboard();
			expect(await ranking()).toEqual({state: 'gathering'});
		});

		test('never counts staff channels, private threads and direct messages', async () => {
			const staffId = (await createChannel(harness, owner.token, guildId, 'staff')).id;
			await overwrite(staffId, guildId, '0', VIEW);
			await active(members[0]!, 50, staffId);
			const chat = (await getChannelRepository().channelData.findUnique(createChannelID(BigInt(chatId))))!;
			const staff = (await getChannelRepository().channelData.findUnique(createChannelID(BigInt(staffId))))!;
			const thread = (parent: Channel, type: number) =>
				new Channel({...parent.toRow(), channel_id: createChannelID(1n), type, parent_id: parent.id});
			const count = (channel: Channel) =>
				countSoverixHomeActivity(gid(), channel, [{userId: members[0]!.userId, xp: 5}], Date.now());
			await count(thread(chat, ChannelTypes.PRIVATE_THREAD));
			await count(thread(staff, ChannelTypes.PUBLIC_THREAD));
			await count(new Channel({...chat.toRow(), type: ChannelTypes.DM}));
			expect(await store.homeActivityOf(guildId, members[0]!.userId)).toEqual([]);
			await count(thread(chat, ChannelTypes.PUBLIC_THREAD));
			expect(await store.homeActivityOf(guildId, members[0]!.userId)).toMatchObject([{xp: 5}]);
		});

		test('forgets who leaves, and whatever is older than the week', async () => {
			vi.useFakeTimers({toFake: ['Date'], now: Date.now()});
			await everyoneActive();
			await leaveGuild(harness, members[0]!.token, guildId);
			expect(await store.homeActivityOf(guildId, members[0]!.userId)).toEqual([]);
			expect((await ready(members[1]!)).entries[0]!.user.id).toBe(members[1]!.userId);
			vi.setSystemTime(Date.now() + 6 * DAY);
			expect((await ranking(members[1]!)).state).toBe('ready');
			vi.setSystemTime(Date.now() + DAY);
			expect(await ranking(members[1]!)).toEqual({state: 'gathering'});
		});

		test('keeps nothing of a ranking that is turned off', async () => {
			for (const off of [{enabled: false}, {blocks: [{type: 'ranking' as const, enabled: false}]}]) {
				await everyoneActive();
				await saved(off);
				expect(await store.homeActivityOf(guildId, members[0]!.userId)).toEqual([]);
				await active(members[0]!, 10);
				expect(await store.homeActivityOf(guildId, members[0]!.userId)).toEqual([]);
				expect((await raw(members[0]!, `${base()}/blocks/ranking`)).response.status).toBe(404);
				await saved({enabled: true, blocks: [{type: 'ranking', enabled: true}]});
			}
			await homes.setEnabled(false);
			await active(members[0]!, 10);
			expect(await store.homeActivityOf(guildId, members[0]!.userId)).toEqual([]);
		});

		test('is not offered unless LevelUP is on, but counts in the shadow mode', async () => {
			await setSoverixLevelMode('shadow');
			await everyoneActive();
			expect((await home()).blocks.map(({type}) => type)).not.toContain('ranking');
			expect((await raw(members[0]!, `${base()}/blocks/ranking`)).response.status).toBe(404);
			expect((await settings()).warnings).toContainEqual({code: 'levels_off'});
			await setSoverixLevelMode('on');
			expect((await ranking()).state).toBe('ready');
		});

		test('is part of the data export', async () => {
			await everyoneActive(1);
			const files = await collectSoverixUserData(uid(members[0]!));
			expect(files.find(({name}) => name === 'soverix/server_home_activity.json')?.data).toEqual([
				{guild_id: guildId, days: [{day: expect.any(String), xp: 100}]},
			]);
		});
	});

	describe('appearing on home pages', () => {
		const appear = (account: TestAccount, shown: boolean) =>
			createBuilder<SoverixHomePrivacyResponse>(harness, account.token)
				.patch('/users/@me/soverix-home')
				.body({shown})
				.execute();
		const listedIds = async (account?: TestAccount) => (await ready(account)).entries.map(({user}) => user.id);

		test('is on until somebody turns it off, and needs the instance switch', async () => {
			const read = () =>
				createBuilder<SoverixHomePrivacyResponse>(harness, members[0]!.token).get('/users/@me/soverix-home');
			expect(await read().execute()).toMatchObject({shown: true});
			expect(await appear(members[0]!, false)).toMatchObject({shown: false});
			expect(await read().execute()).toMatchObject({shown: false});
			await homes.setEnabled(false);
			expect((await read().executeRaw()).response.status).toBe(403);
		});

		test('forgets the week in every community, counts nothing more, and leaves the global XP alone', async () => {
			await everyoneActive();
			const [gone] = members as [TestAccount];
			const other = await createGuild(harness, gone.token, 'Other');
			await store.addHomeActivity(other.id, new Date().toISOString().slice(0, 10), [{userId: gone.userId, xp: 9}]);
			const before = await levels.getLevel(uid(gone));
			await appear(gone, false);
			expect(await store.homeActivityOf(guildId, gone.userId)).toEqual([]);
			expect(await store.homeActivityOf(other.id, gone.userId)).toEqual([]);
			await active(gone, 500);
			expect(await store.homeActivityOf(guildId, gone.userId)).toEqual([]);
			expect(await levels.getLevel(uid(gone))).toEqual(before);
			expect(await listedIds(members[1])).not.toContain(gone.userId);
			expect(await ready(gone)).toMatchObject({own: null, own_off: true});
			expect(await ready(members[1])).not.toHaveProperty('own_off');
			await appear(gone, true);
			await active(gone, 500);
			expect((await listedIds())[0]).toBe(gone.userId);
		});

		test('keeps nothing that was being counted while it was turned off', async () => {
			const [member] = members as [TestAccount];
			const add = store.addHomeActivity.bind(store);
			vi.spyOn(store, 'addHomeActivity').mockImplementationOnce(async (...args) => {
				await appear(member, false);
				await add(...args);
			});
			await active(member, 40);
			expect(await store.homeActivityOf(guildId, member.userId)).toEqual([]);
		});

		test('hides from the new members, whether turned off before joining or after', async () => {
			const after = await join();
			expect(await newcomerIds()).toContain(after.userId);
			await appear(after, false);
			expect(await newcomerIds()).not.toContain(after.userId);
			const before = await createTestAccount(harness);
			await appear(before, false);
			await acceptInvite(harness, before.token, (await createChannelInvite(harness, owner.token, chatId)).code);
			expect(await store.homeNewcomers(guildId, 0, 50)).not.toContain(before.userId);
		});

		test('is in the data export, and goes with the account', async () => {
			const leaver = await join();
			await appear(leaver, false);
			const files = await collectSoverixUserData(uid(leaver));
			expect(files.find(({name}) => name === 'soverix/server_home.json')?.data).toMatchObject({shown: false});
			await setPendingDeletionAt(harness, leaver.userId, new Date(Date.now() - 60_000));
			await createBuilder(harness, '').post(`/test/worker/process-pending-deletion/${leaver.userId}`).execute();
			expect(await homes.getPerson(uid(leaver))).toBeNull();
		});
	});

	describe('base role', () => {
		test('shows names only to members with the role, and to moderators', async () => {
			const verified = await role('Verified');
			await openOnlyFor(verified);
			for (const member of members.slice(0, 5)) await give(member, verified);
			await saved({base_role_id: verified});
			await everyoneActive();
			const outsider = members[5]!;
			expect(await ranking(outsider)).toEqual({state: 'locked'});
			expect(await newcomers(outsider)).toEqual({state: 'locked'});
			// The rest of the page is there for them.
			expect((await home(outsider)).blocks.map(({type}) => type)).toContain('hero');
			const result = await ready();
			expect(result.entries.map(({user}) => user.id)).toEqual(members.slice(0, 5).map(({userId}) => userId));
			await give(outsider, await role('Moderator', Permissions.KICK_MEMBERS.toString()));
			expect((await ready(outsider)).own).toBeNull();
		});

		test('starts counting again for another role, and stops when the role is gone', async () => {
			const verified = await role('Verified');
			await everyoneActive();
			await saved({base_role_id: verified});
			expect(await store.homeActivityOf(guildId, members[0]!.userId)).toEqual([]);
			await active(members[0]!, 10);
			expect(await store.homeActivityOf(guildId, members[0]!.userId)).toHaveLength(1);
			await getGuildRepository().deleteRole(gid(), createRoleID(BigInt(verified)));
			await active(members[1]!, 10);
			expect(await store.homeActivityOf(guildId, members[1]!.userId)).toEqual([]);
			expect(await ranking()).toEqual({state: 'locked'});
			expect((await settings()).warnings).toContainEqual({code: 'base_role_missing', suggested_role_id: guildId});
		});

		test('takes roles of the community only', async () => {
			await refused({base_role_id: '123456789'}, 'SOVERIX_HOME_ROLE_UNAVAILABLE');
			expect((await saved({base_role_id: guildId})).base_role_id).toBeNull();
		});

		test('warns when the role opens no channel, and suggests the automatic role first', async () => {
			expect((await settings()).warnings).toEqual([]);
			await createChannel(harness, owner.token, guildId, 'second');
			const wide = await role('Wide');
			await openOnlyFor(wide);
			// Opens everything too, but is no role for ordinary members.
			await role('Admin', Permissions.ADMINISTRATOR.toString());
			const warningOf = async () => (await settings()).warnings;
			expect(await warningOf()).toEqual([{code: 'base_role_no_channels', suggested_role_id: wide}]);

			const automatic = await role('Automatic');
			await overwrite(chatId, automatic, VIEW, '0');
			await autoRoles.upsertGuild({
				guild_id: gid(),
				enabled: true,
				role_ids: new Set([createRoleID(BigInt(automatic))]),
				delay_minutes: 0,
				accept_role_id: null,
				updated_by: null,
				updated_at: new Date(),
			});
			expect(await warningOf()).toEqual([{code: 'base_role_no_channels', suggested_role_id: automatic}]);

			await overwrite(chatId, guildId, VIEW, '0');
			expect(await warningOf()).toEqual([{code: 'base_role_few_channels', suggested_role_id: wide}]);
			await saved({base_role_id: wide});
			expect(await warningOf()).toEqual([]);
		});

		test('does not take a channel that is only for reading as an open one', async () => {
			for (const channel of await getChannelRepository().channelData.listGuildChannels(gid(), 'enrolled')) {
				const denied = Permissions.SEND_MESSAGES | Permissions.CONNECT;
				await overwrite(channel.id.toString(), guildId, '0', denied.toString());
			}
			expect((await settings()).warnings).toEqual([{code: 'base_role_no_channels', suggested_role_id: null}]);
		});
	});

	describe('newcomers', () => {
		test('lists who joined this week, newest first, until they leave', async () => {
			vi.useFakeTimers({toFake: ['Date'], now: Date.now()});
			await saved({blocks: [{type: 'newcomers', enabled: false}]});
			await saved({blocks: [{type: 'newcomers', enabled: true}]});
			const first = await join();
			vi.setSystemTime(Date.now() + DAY);
			const second = await join();
			expect(await newcomerIds()).toEqual([second.userId, first.userId]);
			await leaveGuild(harness, second.token, guildId);
			expect(await newcomerIds()).toEqual([first.userId]);
			vi.setSystemTime(Date.now() + 6.5 * DAY);
			expect(await newcomerIds()).toEqual([]);
		});

		test('notes nobody while the block is off', async () => {
			await join();
			await saved({blocks: [{type: 'newcomers', enabled: false}]});
			await join();
			await saved({blocks: [{type: 'newcomers', enabled: true}]});
			expect(await newcomerIds()).toEqual([]);
		});

		test('waits for the base role', async () => {
			const verified = await role('Verified');
			await saved({base_role_id: verified});
			const joined = await join();
			expect(await newcomerIds(owner)).not.toContain(joined.userId);
			await give(joined, verified);
			expect(await newcomerIds(owner)).toContain(joined.userId);
		});

		test('does not present raiders', async () => {
			await join();
			await setGuildFeatures(harness, guildId, {add: [GuildFeatures.RAID_DETECTED]});
			expect(await newcomerIds()).toEqual([]);
			expect((await home()).blocks.map(({type}) => type)).not.toContain('newcomers');
		});
	});

	test('keeps nothing of a deleted account, not even what was counted while it left', async () => {
		const leaver = await join();
		await everyoneActive();
		await list(leaver);
		await active(leaver, 70);
		expect(await store.homeActivityOf(guildId, leaver.userId)).toMatchObject([{xp: 70}]);
		const forget = store.forgetHomeMember.bind(store);
		const forgotten = vi.spyOn(store, 'forgetHomeMember').mockImplementationOnce(async (guild, user) => {
			await forget(guild, user);
			await active(leaver, 3);
		});
		await setPendingDeletionAt(harness, leaver.userId, new Date(Date.now() - 60_000));
		await createBuilder(harness, '').post(`/test/worker/process-pending-deletion/${leaver.userId}`).execute();
		expect(forgotten).toHaveBeenCalledTimes(2);
		expect(await store.homeActivityOf(guildId, leaver.userId)).toEqual([]);
		expect(await store.homeNewcomers(guildId, 0, 10)).not.toContain(leaver.userId);
		expect(await store.homeActivityOf(guildId, members[0]!.userId)).toMatchObject([{xp: 100}]);
	});

	test('keeps nothing of a deleted community', async () => {
		await everyoneActive();
		await join();
		await onSoverixHomeGuildDeleted(gid());
		expect(await homes.get(gid())).toBeNull();
		expect(await store.homeActivityOf(guildId, members[0]!.userId)).toEqual([]);
		expect(await store.homeNewcomers(guildId, 0, 10)).toEqual([]);
	});
});
