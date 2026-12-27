// SPDX-License-Identifier: AGPL-3.0-or-later

import type {TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createGuildID, createUserID} from '@app/api/BrandedTypes';
import {createTestChannelService} from '@app/api/channel/tests/CrosspostTestUtils';
import {threadsRequest} from '@app/api/channel/tests/ThreadTestUtils';
import {clearChannelThreadsTaintCacheForTesting} from '@app/api/experiment/ChannelThreadsGate';
import {recordGuildDeletions} from '@app/api/guild/tests/GuildDeletionTestUtils';
import {addMemberRole, createChannel, createRole, setupTestGuildWithMembers} from '@app/api/guild/tests/GuildTestUtils';
import {ensureSessionStarted} from '@app/api/message/tests/MessageTestUtils';
import {getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {soverixCaseRepository as caseLog} from '@app/api/soverix_automation/SoverixCaseRepository';
import {soverixWordFilterCache} from '@app/api/soverix_automation/SoverixWordFilterCache';
import {
	type SoverixWordFilterLogPayload,
	sendSoverixWordFilterLog,
} from '@app/api/soverix_automation/SoverixWordFilterLog';
import {getSoverixWordFilter, setSoverixWordFilterSwitch} from '@app/api/soverix_automation/SoverixWordFilterService';
import {getSoverixMemberWarnings} from '@app/api/soverix_automation/SoverixWordFilterWarnings';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import type {RecordingWorkerService} from '@app/api/test/RecordingWorkerService';
import {createBuilder, createBuilderWithoutAuth} from '@app/api/test/TestRequestBuilder';
import {createWebhook} from '@app/api/webhook/tests/WebhookTestUtils';
import {ChannelTypes, Permissions} from '@fluxer/constants/src/ChannelConstants';
import {SoverixWordFilterErrorCodes as Codes} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {
	SoverixWordFilterResponse,
	SoverixWordFilterUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

interface Answer {
	id?: string;
	code?: string;
	place?: string;
	warnings?: number;
}

describe('Soverix word filter on nicknames, titles and webhooks', () => {
	let harness: ApiTestHarness;
	let worker: RecordingWorkerService;
	let owner: TestAccount;
	let member: TestAccount;
	let guildId: string;
	let channelId: string;
	let logId: string;

	const ALL = {check_nicknames: true, check_thread_names: true, check_webhooks: true};
	const save = async (patch: Partial<SoverixWordFilterUpdateBody> = {}, add = ['szar']) =>
		createBuilder<SoverixWordFilterResponse>(harness, owner.token)
			.put(`/guilds/${guildId}/soverix-automation/word-filter`)
			.body({
				enabled: true,
				log_channel_id: logId,
				action: 'block',
				accents: true,
				exempt_moderators: true,
				exempt_role_ids: [],
				exempt_channel_ids: [],
				...patch,
				entries: {add: add.map((text) => ({text, mode: 'word', action: null})), change: [], remove: []},
				allowed: {add: [], remove: []},
			})
			.expect(200)
			.execute();
	const setNick = async (nick: string | null, account = member, target = '@me') => {
		const {response, json} = await createBuilder<Answer>(harness, account.token)
			.patch(`/guilds/${guildId}/members/${target}`)
			.body({nick})
			.executeRaw();
		return {status: response.status, json};
	};
	const thread = async (name: string, account = member, body: object = {}, parent = channelId) => {
		const {response, json} = await threadsRequest<Answer>(harness, account.token)
			.post(`/channels/${parent}/threads`)
			.body({name, type: ChannelTypes.PUBLIC_THREAD, ...body})
			.executeRaw();
		return {status: response.status, json};
	};
	const hook = async (
		path: string,
		body: object,
		method: 'post' | 'patch' = 'post',
		headers: Record<string, string> = {},
	) => {
		const builder = createBuilderWithoutAuth<Answer>(harness)[method](path).body(body);
		for (const [name, value] of Object.entries(headers)) builder.header(name, value);
		const {response, text} = await builder.executeRaw();
		return {status: response.status, text, retryAfter: response.headers.get('Retry-After')};
	};
	const messages = async (channel = channelId) =>
		createBuilder<Array<{id: string; content: string}>>(harness, owner.token)
			.get(`/channels/${channel}/messages`)
			.execute();
	const warnings = async () => {
		const guild = createGuildID(BigInt(guildId));
		const {escalation} = await getSoverixWordFilter(guild);
		return (await getSoverixMemberWarnings(guild, createUserID(BigInt(member.userId)), escalation)).count;
	};
	const lastLog = async (count: number) => {
		await vi.waitFor(() => expect(worker.byTask('soverixWordFilterLog')).toHaveLength(count));
		const payload = worker.byTask('soverixWordFilterLog').at(-1)!.payload as never as SoverixWordFilterLogPayload;
		expect(await sendSoverixWordFilterLog(createTestChannelService(), payload)).toBe(true);
		const newest = (await messages(logId)).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? 1 : -1))[0]!;
		return newest.content;
	};

	beforeEach(async () => {
		clearChannelThreadsTaintCacheForTesting();
		harness = await createApiTestHarness();
		worker = recordGuildDeletions();
		const setup = await setupTestGuildWithMembers(harness, 1);
		owner = setup.owner;
		member = setup.members[0]!;
		guildId = setup.guild.id;
		channelId = (await createChannel(harness, owner.token, guildId, 'chat')).id;
		logId = (await createChannel(harness, owner.token, guildId, 'log')).id;
		await ensureSessionStarted(harness, owner.token);
		await ensureSessionStarted(harness, member.token);
		await automation.setEnabled(true);
		await setSoverixWordFilterSwitch(true);
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		await harness?.shutdown();
	});

	test('all three are off at first, and an older client leaves them as they are', async () => {
		expect(await save()).toMatchObject({check_nicknames: false, check_thread_names: false, check_webhooks: false});
		const webhook = await createWebhook(harness, channelId, owner.token, 'Hook');
		expect((await setNick('szar')).status).toBe(200);
		expect((await thread('szar')).status).toBe(201);
		expect((await hook(`/webhooks/${webhook.id}/${webhook.token}`, {content: 'szar'})).status).toBe(204);
		expect(await save(ALL, [])).toMatchObject(ALL);
		expect(await save({}, [])).toMatchObject(ALL);
	});

	describe('nicknames', () => {
		test('refuses the own nickname, and punishes nobody', async () => {
			await save({...ALL, action: 'warn'});
			const {status, json} = await setNick('sz4r');
			expect([status, json.code, json.place]).toEqual([403, Codes.BLOCKED, 'nickname']);
			expect(await warnings()).toBe(0);
			const saved = await getGuildRepository().getMember(
				createGuildID(BigInt(guildId)),
				createUserID(BigInt(member.userId)),
			);
			expect(saved?.nickname).toBeNull();
			const log = await lastLog(1);
			expect(log).toContain('Where: nickname');
			expect(log).toContain('Action: nickname not changed');
			expect(log).not.toContain('Channel:');
			expect((await setNick('kedves')).status).toBe(200);
			expect((await setNick(null)).status).toBe(200);
		});

		test('leaves moderators, and what they give to others, alone', async () => {
			await save(ALL);
			expect((await setNick('szar', owner)).status).toBe(200);
			expect((await setNick('szar', owner, member.userId)).status).toBe(200);
			// The same one again is no change.
			expect((await setNick('szar')).status).toBe(200);
			await setNick(null);
			const {id} = await createRole(harness, owner.token, guildId, {name: 'szabad', permissions: '0'});
			await addMemberRole(harness, owner.token, guildId, member.userId, id);
			await save({...ALL, exempt_role_ids: [id]}, []);
			expect((await setNick('szar')).status).toBe(200);
		});

		test('only logs a word that is only logged', async () => {
			await save({...ALL, action: 'log'});
			expect((await setNick('szar')).status).toBe(200);
			expect(await lastLog(1)).toContain('only logged');
		});
	});

	describe('titles', () => {
		test('of a new and of a renamed thread count like a message', async () => {
			await caseLog.setSwitchedOn(true);
			await createBuilder(harness, owner.token)
				.put(`/guilds/${guildId}/soverix-automation/cases/settings`)
				.body({enabled: true, retention_days: 365, access: {warn: [], view: [], manage: []}})
				.expect(200)
				.execute();
			await save({...ALL, action: 'warn'});
			const refused = await thread('ez szar');
			expect(refused).toMatchObject({status: 403, json: {code: Codes.BLOCKED, place: 'thread', warnings: 1}});
			expect(await lastLog(1)).toContain('Action: title blocked');
			const {status, json} = await thread('jo cim');
			expect(status).toBe(201);
			const rename = (name: string, account = member) =>
				threadsRequest<Answer>(harness, account.token).patch(`/channels/${json.id}`).body({name}).executeRaw();
			expect((await rename('szar')).json).toMatchObject({code: Codes.BLOCKED, place: 'thread', warnings: 2});
			expect((await rename('masik cim')).response.status).toBe(200);
			expect((await rename('szar', owner)).response.status).toBe(200);
			// Nothing about the title changes.
			expect((await rename('szar')).response.status).toBe(200);
			expect(await warnings()).toBe(2);
			const [newest] = await caseLog.listNewest(createGuildID(BigInt(guildId)), Number.MAX_SAFE_INTEGER, 5);
			expect(newest).toMatchObject({kind: 'warning', source: 'word_filter', rule: 's**r'});
		});

		test('of a thread on a message is checked too, an exempt channel is not', async () => {
			await save(ALL);
			const {id} = await createBuilder<{id: string}>(harness, member.token)
				.post(`/channels/${channelId}/messages`)
				.body({content: 'szia'})
				.execute();
			const onMessage = async () =>
				(
					await threadsRequest(harness, member.token)
						.post(`/channels/${channelId}/messages/${id}/threads`)
						.body({name: 'szar'})
						.executeRaw()
				).response.status;
			expect(await onMessage()).toBe(403);
			await save({...ALL, exempt_channel_ids: [channelId]}, []);
			expect(await onMessage()).toBe(201);
		});

		test('of a forum post and its message bring one warning', async () => {
			await save({...ALL, action: 'warn'});
			const forum = await threadsRequest<{id: string}>(harness, owner.token)
				.post(`/guilds/${guildId}/channels`)
				.body({name: 'forum', type: ChannelTypes.GUILD_FORUM})
				.execute();
			const post = (name: string, content: string) => thread(name, member, {message: {content}}, forum.id);
			expect((await post('szar', 'szar')).json).toMatchObject({code: Codes.BLOCKED, warnings: 1});
			expect((await post('szar', 'szia')).json).toMatchObject({code: Codes.BLOCKED, warnings: 2});
			expect((await post('szia', 'szia')).status).toBe(201);
			expect(await warnings()).toBe(2);
			await save({check_thread_names: false}, []);
			expect((await post('szar', 'szia')).status).toBe(201);
		});

		test('turning them on needs the permission to time out members when a word brings a timeout', async () => {
			await save({action: 'timeout'});
			const {id} = await createRole(harness, owner.token, guildId, {
				name: 'manager',
				permissions: Permissions.MANAGE_GUILD.toString(),
			});
			await addMemberRole(harness, owner.token, guildId, member.userId, id);
			const turnOn = async (key: keyof typeof ALL) =>
				(
					await createBuilder<Answer>(harness, member.token)
						.put(`/guilds/${guildId}/soverix-automation/word-filter`)
						.body({
							enabled: true,
							log_channel_id: logId,
							action: 'timeout',
							accents: true,
							exempt_moderators: true,
							exempt_role_ids: [],
							exempt_channel_ids: [],
							[key]: true,
							entries: {add: [], change: [], remove: []},
							allowed: {add: [], remove: []},
						})
						.executeRaw()
				).response.status;
			expect(await turnOn('check_thread_names')).toBe(403);
			expect(await turnOn('check_nicknames')).toBe(200);
			expect(await turnOn('check_webhooks')).toBe(200);
		});
	});

	describe('webhooks', () => {
		test('the ordinary address answers that it is refused for good', async () => {
			await save(ALL);
			const webhook = await createWebhook(harness, channelId, owner.token, 'Hirek');
			const path = `/webhooks/${webhook.id}/${webhook.token}`;
			for (const body of [
				{content: 'szar'},
				{content: 'szia', username: 'szar'},
				{embeds: [{title: 'cim', description: 'ez szar'}]},
			]) {
				const {status, text, retryAfter} = await hook(path, body);
				expect([status, JSON.parse(text).code, retryAfter]).toEqual([403, Codes.BLOCKED, null]);
			}
			expect(await messages()).toEqual([]);
			const log = await lastLog(3);
			expect(log).toContain('webhook: Hirek');
			expect(log).toContain('Action: message blocked');

			const sent = JSON.parse((await hook(`${path}?wait=true`, {content: 'szia'})).text) as {id: string};
			expect((await hook(`${path}/messages/${sent.id}`, {content: 'szar'}, 'patch')).status).toBe(403);
			expect((await messages()).map(({content}) => content)).toEqual(['szia']);
			await save({...ALL, exempt_channel_ids: [channelId]}, []);
			expect((await hook(path, {content: 'szar'})).status).toBe(204);
		});

		test('the services get their ordinary answer, and nothing appears', async () => {
			await save(ALL);
			const webhook = await createWebhook(harness, channelId, owner.token, 'Hirek');
			const path = `/webhooks/${webhook.id}/${webhook.token}`;
			const user = {id: 1, login: 'x', html_url: 'https://github.com/x', avatar_url: 'https://github.com/x.png'};
			const push = (title: string) => ({
				action: 'opened',
				issue: {id: 1, number: 1, title, body: '', html_url: 'https://github.com/x/y/issues/1', user},
				repository: {id: 1, full_name: 'x/y', name: 'y', html_url: 'https://github.com/x/y'},
				sender: user,
			});
			const github = {'X-GitHub-Event': 'issues'};
			const good = await hook(`${path}/slack`, {text: 'szia'});
			const bad = await hook(`${path}/slack`, {text: 'szar'});
			expect([bad.status, bad.text]).toEqual([good.status, good.text]);
			expect((await hook(`${path}/github`, push('szar'), 'post', github)).status).toBe(204);
			expect(await messages()).toHaveLength(1);
			expect((await hook(`${path}/github`, push('jo'), 'post', github)).status).toBe(204);
			expect(await messages()).toHaveLength(2);
			await vi.waitFor(() => expect(worker.byTask('soverixWordFilterLog')).toHaveLength(2));
		});
	});

	test('an error of the filter lets everything through', async () => {
		await save(ALL);
		const webhook = await createWebhook(harness, channelId, owner.token, 'Hook');
		const filter = soverixWordFilterCache.get(createGuildID(BigInt(guildId)))!;
		vi.spyOn(filter.matcher, 'find').mockImplementation(() => {
			throw new Error('broken');
		});
		expect((await setNick('szar')).status).toBe(200);
		expect((await thread('szar')).status).toBe(201);
		expect((await hook(`/webhooks/${webhook.id}/${webhook.token}`, {content: 'szar'})).status).toBe(204);
	});
});
