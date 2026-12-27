// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createChannelID, createGuildID, createUserID, type UserID} from '@app/api/BrandedTypes';
import {setGuildFeatures} from '@app/api/channel/tests/AnnouncementTestUtils';
import {createPermissionOverwrite, deleteChannel} from '@app/api/channel/tests/ChannelTestUtils';
import {createTestChannelService} from '@app/api/channel/tests/CrosspostTestUtils';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import {processRecordedGuildDeletions, recordGuildDeletions} from '@app/api/guild/tests/GuildDeletionTestUtils';
import {
	acceptInvite,
	addMemberRole,
	createChannel,
	createChannelInvite,
	createRole,
	leaveGuild,
	setupTestGuildWithMembers,
} from '@app/api/guild/tests/GuildTestUtils';
import {phraseBlocklistCache} from '@app/api/middleware/PhraseBlocklistCache';
import {getKVClient, getSnowflakeService} from '@app/api/middleware/ServiceRegistry';
import {getChannelRepository, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {runSoverixAutomationTick} from '@app/api/soverix_automation/SoverixAutomationSender';
import {SOVERIX_SENDERS, useSoverixSender} from '@app/api/soverix_automation/tests/SoverixSenderTestUtils';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import type {RecordingWorkerService} from '@app/api/test/RecordingWorkerService';
import {createTestWorkerHelpers} from '@app/api/test/SyncTaskWorkerService';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {ChannelTypes, Permissions} from '@fluxer/constants/src/ChannelConstants';
import {
	escapeSoverixAutomationName,
	renderSoverixAutomationText,
	SOVERIX_AUTOMATION_MESSAGE_MAX_LENGTH,
	SOVERIX_AUTOMATION_QUEUE_AUDIT_KEY,
	soverixAutomationChannelLinks,
} from '@fluxer/constants/src/SoverixAutomationConstants';
import type {SoverixAutomationSettingsResponse} from '@fluxer/schema/src/domains/guild/SoverixAutomationSchemas';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';

describe('Soverix automation text', () => {
	const values = {user: '<@1>', username: '{server}', server: 'S', membercount: '3'};
	test('fills in every placeholder once', () => {
		expect(renderSoverixAutomationText('{user} {username} {server} {membercount} {other}', values)).toBe(
			'<@1> {server} S 3 {other}',
		);
	});
	test('caps the finished message', () => {
		const long = renderSoverixAutomationText('{server}'.repeat(100), {...values, server: 'x'.repeat(100)});
		expect(long).toHaveLength(SOVERIX_AUTOMATION_MESSAGE_MAX_LENGTH);
	});
	test('escapes formatting, mentions, links and line breaks in names', () => {
		expect(escapeSoverixAutomationName('**@everyone**\n<@1>')).toBe('\\*\\*\\@everyone\\*\\* \\<\\@1\\>');
		expect(escapeSoverixAutomationName('https://a.example')).toBe('https\\://a\\.example');
	});
	test('lists linked channels once', () => {
		expect(soverixAutomationChannelLinks('<#12> <#34> <#12> <@&5> #x')).toEqual(['12', '34']);
	});
});

describe.each(SOVERIX_SENDERS)('Soverix automation, sent by %s', (sender) => {
	let harness: ApiTestHarness;
	let senderId: UserID;
	let worker: RecordingWorkerService;
	let owner: TestAccount;
	let member: TestAccount;
	let guildId: string;
	let channelId: string;
	let invite: string;

	const module = (patch: Record<string, unknown> = {}) => ({
		enabled: true,
		channel_id: channelId,
		text: 'Hi {user}',
		...patch,
	});
	const save = (body: Record<string, unknown>, token = owner.token) =>
		createBuilder(harness, token).put(`/guilds/${guildId}/soverix-automation`).body(body).executeRaw();
	const settings = () =>
		createBuilder<SoverixAutomationSettingsResponse>(harness, owner.token)
			.get(`/guilds/${guildId}/soverix-automation`)
			.execute();
	const join = async () => {
		const account = await createTestAccount(harness);
		await acceptInvite(harness, account.token, invite);
		return account;
	};
	const tick = () =>
		runSoverixAutomationTick({channelService: createTestChannelService(), logger: createTestWorkerHelpers().logger});
	/** Ticks as if the time between two messages had passed. */
	const paced = async () => {
		await getKVClient().del(`svx:auto:pace:${guildId}`);
		return await tick();
	};
	const messages = async (id = channelId) => {
		const rows = await getChannelRepository().messages.listMessages(createChannelID(BigInt(id)), undefined, 100);
		return rows.filter((row) => row.authorId === senderId).sort((a, b) => (a.id < b.id ? -1 : 1));
	};
	const contents = async (id = channelId) => (await messages(id)).map((row) => row.content);
	const queue = () => automation.listQueue(createGuildID(BigInt(guildId)), 1000);
	const auditLogs = async () =>
		(await getGuildRepository().listAuditLogs({guildId: createGuildID(BigInt(guildId)), limit: 50})).filter(
			(log) => log.actionType === AuditLogActionType.GUILD_UPDATE,
		);

	beforeEach(async () => {
		harness = await createApiTestHarness();
		worker = recordGuildDeletions();
		const setup = await setupTestGuildWithMembers(harness, 1);
		owner = setup.owner;
		member = setup.members[0]!;
		guildId = setup.guild.id;
		channelId = (await createChannel(harness, owner.token, guildId, 'welcome')).id;
		invite = (await createChannelInvite(harness, owner.token, channelId)).code;
		await automation.setEnabled(true);
		senderId = await useSoverixSender(harness, sender);
	});
	afterEach(async () => {
		phraseBlocklistCache.resetForTesting();
		await harness?.shutdown();
	});

	test('is off by default, for the instance and for the community', async () => {
		await automation.setEnabled(false);
		expect((await save({welcome: module()})).response.status).toBe(403);
		await automation.setEnabled(true);
		expect(await settings()).toEqual({
			welcome: {enabled: false, channel_id: null, text: ''},
			goodbye: {enabled: false, channel_id: null, text: ''},
			warnings: [],
		});
		await join();
		expect(await queue()).toEqual([]);
	});

	test('welcomes a new member as the system account and mentions only them', async () => {
		expect((await save({welcome: module({text: '@everyone {user} <#1>'})})).response.status).toBe(400);
		expect(
			(await save({welcome: module({text: `@everyone Hi {user}, {username}: {membercount} <#${channelId}>`})})).response
				.status,
		).toBe(200);
		const joined = await join();
		expect(await tick()).toBe(1);
		const [message] = await messages();
		expect(message!.content).toMatch(new RegExp(`^@everyone Hi <@${joined.userId}>, .+: 3 <#${channelId}>$`, 'u'));
		expect([...message!.mentionedUserIds]).toEqual([createUserID(BigInt(joined.userId))]);
		expect(message!.mentionEveryone).toBe(false);
		expect(await automation.hasQueues()).toBe(true);
		await tick();
		expect(await automation.hasQueues()).toBe(false);
	});

	test('sends one message at a time, in the order of the joins', async () => {
		await save({welcome: module()});
		const joined = [await join(), await join(), await join()];
		expect(await tick()).toBe(1);
		expect(await tick()).toBe(0);
		expect(await contents()).toHaveLength(1);
		await paced();
		await paced();
		expect(await contents()).toEqual(joined.map(({userId}) => `Hi <@${userId}>`));
	});

	test('skips whoever left, was kicked or was banned before their turn', async () => {
		await save({welcome: module(), goodbye: module({text: 'Bye {username}'})});
		const [left, kicked, banned, stayed] = [await join(), await join(), await join(), await join()];
		await leaveGuild(harness, left.token, guildId);
		await createBuilder(harness, owner.token)
			.delete(`/guilds/${guildId}/members/${kicked.userId}`)
			.expect(204)
			.execute();
		await createBuilder(harness, owner.token)
			.put(`/guilds/${guildId}/bans/${banned.userId}`)
			.body({})
			.expect(204)
			.execute();
		expect(await tick()).toBe(1);
		expect(await contents()).toEqual([`Hi <@${stayed.userId}>`]);
		await paced();
		expect(await contents()).toHaveLength(1);
		expect(await queue()).toEqual([]);
	});

	test('welcomes someone who came back once', async () => {
		await save({welcome: module()});
		const account = await join();
		await leaveGuild(harness, account.token, guildId);
		await acceptInvite(harness, account.token, invite);
		await tick();
		await paced();
		expect(await contents()).toEqual([`Hi <@${account.userId}>`]);
	});

	test('waits during a raid, then welcomes only who is still a member', async () => {
		await save({welcome: module()});
		const raider = await join();
		const real = await join();
		await setGuildFeatures(harness, guildId, {add: ['RAID_DETECTED']});
		expect(await tick()).toBe(0);
		expect(await queue()).toHaveLength(2);
		await createBuilder(harness, owner.token)
			.put(`/guilds/${guildId}/bans/${raider.userId}`)
			.body({})
			.expect(204)
			.execute();
		await setGuildFeatures(harness, guildId, {remove: ['RAID_DETECTED']});
		expect(await tick()).toBe(1);
		expect(await contents()).toEqual([`Hi <@${real.userId}>`]);
	});

	test('notes a long queue once in the audit log', async () => {
		await save({welcome: module()});
		const id = createGuildID(BigInt(guildId));
		const user = createUserID(BigInt(member.userId));
		for (let index = 0; index < 202; index++) {
			await automation.enqueue({
				guild_id: id,
				entry_id: await getSnowflakeService().generate(),
				kind: 'welcome',
				user_id: user,
				joined_at: new Date(0),
			});
		}
		await setGuildFeatures(harness, guildId, {add: ['RAID_DETECTED']});
		await tick();
		await tick();
		const notes = (await auditLogs()).filter((log) =>
			log.changes?.some((change) => change.key === SOVERIX_AUTOMATION_QUEUE_AUDIT_KEY),
		);
		expect(notes).toHaveLength(1);
		expect(notes[0]!.userId).toBe(SYSTEM_USER_ID);
	});

	test('says goodbye without a mention, but not after a kick or a ban', async () => {
		await save({goodbye: module({text: 'Bye {user}'})});
		const [kicked, banned] = [await join(), await join()];
		await createBuilder(harness, owner.token)
			.delete(`/guilds/${guildId}/members/${kicked.userId}`)
			.expect(204)
			.execute();
		await createBuilder(harness, owner.token)
			.put(`/guilds/${guildId}/bans/${banned.userId}`)
			.body({})
			.expect(204)
			.execute();
		expect(await queue()).toEqual([]);
		await leaveGuild(harness, member.token, guildId);
		expect(await tick()).toBe(1);
		const [message] = await messages();
		expect(message!.content).toMatch(/^Bye [^<]+$/u);
		expect(message!.mentionedUserIds.size).toBe(0);
	});

	test('drops the queue when the module or the instance switch is turned off', async () => {
		await save({welcome: module()});
		await join();
		await save({welcome: module({enabled: false})});
		expect(await tick()).toBe(0);
		expect(await queue()).toEqual([]);
		await save({welcome: module()});
		await join();
		await automation.setEnabled(false);
		expect(await tick()).toBe(0);
		expect(await automation.hasQueues()).toBe(false);
		expect(await contents()).toEqual([]);
	});

	test('needs MANAGE_GUILD, a channel and a text of at most 1000 characters', async () => {
		expect((await save({welcome: module()}, member.token)).response.status).toBe(403);
		for (const patch of [{channel_id: null}, {text: '  '}, {text: 'x'.repeat(1001)}]) {
			expect((await save({welcome: module(patch)})).response.status).toBe(400);
		}
		expect((await save({welcome: module({text: 'x'.repeat(1000)})})).response.status).toBe(200);
	});

	test('rejects voice channels and channels of other communities', async () => {
		const voice = await createChannel(harness, owner.token, guildId, 'voice', ChannelTypes.GUILD_VOICE);
		const other = await setupTestGuildWithMembers(harness, 0);
		const foreign = await createChannel(harness, other.owner.token, other.guild.id, 'foreign');
		for (const id of [voice.id, foreign.id]) {
			const {response, text} = await save({welcome: module({channel_id: id})});
			expect(response.status).toBe(400);
			expect(text).toContain('SOVERIX_AUTOMATION_CHANNEL_UNAVAILABLE');
		}
		const {response, text} = await save({welcome: module({text: `Hi <#${foreign.id}>`})});
		expect(response.status).toBe(400);
		expect(text).toContain('SOVERIX_AUTOMATION_LINK_UNAVAILABLE');
	});

	test('does not let a manager write where they cannot write themselves', async () => {
		const role = await createRole(harness, owner.token, guildId, {
			name: 'manager',
			permissions: Permissions.MANAGE_GUILD.toString(),
		});
		await addMemberRole(harness, owner.token, guildId, member.userId, role.id);
		expect((await save({welcome: module()}, member.token)).response.status).toBe(200);
		await createPermissionOverwrite(harness, owner.token, channelId, guildId, {
			type: 0,
			allow: '0',
			deny: Permissions.SEND_MESSAGES.toString(),
		});
		const {response, text} = await save({welcome: module({text: 'Other'})}, member.token);
		expect(response.status).toBe(403);
		expect(text).toContain('SOVERIX_AUTOMATION_CHANNEL_FORBIDDEN');
		// Read-only for members is fine: the system account can still write there.
		expect((await save({welcome: module({text: 'Other'})})).response.status).toBe(200);
		expect((await settings()).warnings).toEqual([]);
	});

	test('warns about hidden and deleted channels', async () => {
		const rules = await createChannel(harness, owner.token, guildId, 'rules');
		for (const id of [channelId, rules.id]) {
			await createPermissionOverwrite(harness, owner.token, id, guildId, {
				type: 0,
				allow: '0',
				deny: Permissions.VIEW_CHANNEL.toString(),
			});
		}
		expect((await save({welcome: module({text: `Read <#${rules.id}>`})})).response.status).toBe(200);
		expect((await settings()).warnings).toEqual([
			{module: 'welcome', code: 'channel_hidden', channel_id: channelId},
			{module: 'welcome', code: 'link_hidden', channel_id: rules.id},
		]);
		await deleteChannel(harness, owner.token, rules.id);
		expect((await settings()).warnings[1]).toEqual({module: 'welcome', code: 'link_missing', channel_id: rules.id});
		await deleteChannel(harness, owner.token, channelId);
		expect((await settings()).warnings[0]?.code).toBe('channel_missing');
	});

	test('checks the text against the phrase bans, on save and before sending', async () => {
		phraseBlocklistCache.add('forbidden words');
		expect((await save({welcome: module({text: 'Some forbidden words'})})).response.status).toBe(403);
		expect((await save({welcome: module({text: 'Later banned'})})).response.status).toBe(200);
		await join();
		phraseBlocklistCache.add('later banned');
		expect(await tick()).toBe(0);
		expect(await contents()).toEqual([]);
		expect(await queue()).toEqual([]);
	});

	test('records who changed what in the audit log', async () => {
		await save({welcome: module()});
		await save({welcome: module()});
		const logs = await auditLogs();
		expect(logs).toHaveLength(1);
		expect(logs[0]!.userId).toBe(createUserID(BigInt(owner.userId)));
		expect(logs[0]!.changes?.map((change) => change.key).sort()).toEqual([
			'soverix_welcome_channel_id',
			'soverix_welcome_enabled',
			'soverix_welcome_text',
		]);
	});

	test('sends a test message for whoever asks, before anything is saved, and takes it back', async () => {
		const role = await createRole(harness, owner.token, guildId, {
			name: 'manager',
			permissions: Permissions.MANAGE_GUILD.toString(),
		});
		const path = `/guilds/${guildId}/soverix-automation/test`;
		const send = (body: Record<string, unknown>, token = member.token) =>
			createBuilder(harness, token)
				.post(path)
				.body({module: 'welcome', channel_id: channelId, text: 'Hi {user}', ...body})
				.executeRaw();
		const remove = (id: string, status: number, token = member.token) =>
			createBuilder(harness, token).delete(`${path}/${id}`).expect(status).execute();
		expect((await send({})).response.status).toBe(403);
		await addMemberRole(harness, owner.token, guildId, member.userId, role.id);
		expect((await send({channel_id: null})).response.status).toBe(400);
		expect((await send({text: ' '})).response.status).toBe(400);
		const sent = await send({});
		expect(sent.response.status).toBe(200);
		const {message_id: id} = JSON.parse(sent.text) as {message_id: string};
		expect((await send({module: 'goodbye', text: 'Bye {user}'})).response.status).toBe(200);
		const [welcome, goodbye] = await messages();
		expect(welcome!.content).toBe(`Hi <@${member.userId}>`);
		expect([...welcome!.mentionedUserIds]).toEqual([createUserID(BigInt(member.userId))]);
		expect(goodbye!.content).toMatch(/^Bye [^<]+$/u);
		expect((await settings()).welcome.enabled).toBe(false);
		expect(await queue()).toEqual([]);
		const keys = (await auditLogs()).flatMap((log) => log.changes?.map((change) => change.key) ?? []);
		expect(keys.sort()).toEqual(['soverix_goodbye_test', 'soverix_welcome_test']);
		const outsider = await createTestAccount(harness);
		await createBuilder(harness, outsider.token).delete(`${path}/${id}`).expect(404).execute();
		await remove(id, 204);
		await remove(id, 404);
		expect(await contents()).toEqual([goodbye!.content]);
	});

	test('takes back only test messages', async () => {
		await save({welcome: module()});
		await join();
		await tick();
		const [message] = await messages();
		await createBuilder(harness, owner.token)
			.delete(`/guilds/${guildId}/soverix-automation/test/${message!.id}`)
			.expect(404)
			.execute();
		expect(await contents()).toHaveLength(1);
	});

	test('checks a test message like a saved one', async () => {
		phraseBlocklistCache.add('forbidden words');
		const send = (body: Record<string, unknown>) =>
			createBuilder(harness, owner.token)
				.post(`/guilds/${guildId}/soverix-automation/test`)
				.body({module: 'welcome', channel_id: channelId, text: 'Hi', ...body})
				.executeRaw();
		expect((await send({text: 'Some forbidden words'})).response.status).toBe(403);
		expect((await send({text: '<#1>'})).response.status).toBe(400);
		await automation.setEnabled(false);
		expect((await send({})).response.status).toBe(403);
		expect(await contents()).toEqual([]);
	});

	test('forgets a deleted community', async () => {
		await save({welcome: module()});
		await join();
		await createBuilder(harness, owner.token)
			.post(`/guilds/${guildId}/delete`)
			.body({password: owner.password})
			.expect(204)
			.execute();
		await processRecordedGuildDeletions(worker);
		expect(await automation.getGuild(createGuildID(BigInt(guildId)))).toBeNull();
		expect(await automation.hasQueues()).toBe(false);
	});
});
