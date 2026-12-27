// SPDX-License-Identifier: AGPL-3.0-or-later

import type {TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createChannelID, createGuildID, createUserID, type UserID} from '@app/api/BrandedTypes';
import {createPermissionOverwrite} from '@app/api/channel/tests/ChannelTestUtils';
import {createTestChannelService} from '@app/api/channel/tests/CrosspostTestUtils';
import {recordGuildDeletions} from '@app/api/guild/tests/GuildDeletionTestUtils';
import {
	addMemberRole,
	createChannel,
	createGuild,
	createRole,
	setupTestGuildWithMembers,
} from '@app/api/guild/tests/GuildTestUtils';
import {ensureSessionStarted} from '@app/api/message/tests/MessageTestUtils';
import {getKVClient, getSnowflakeService} from '@app/api/middleware/ServiceRegistry';
import {
	getCacheService,
	getChannelRepository,
	getGuildRepository,
	getUserRepository,
} from '@app/api/middleware/ServiceSingletons';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {
	runSoverixCaseNotice,
	type SoverixCaseNoticePayload,
	soverixCaseNoticeTask,
} from '@app/api/soverix_automation/SoverixCaseNotice';
import {soverixCaseRepository as caseLog} from '@app/api/soverix_automation/SoverixCaseRepository';
import {soverixWordFilterRepository as wordFilters} from '@app/api/soverix_automation/SoverixWordFilterRepository';
import {getSoverixWordFilter} from '@app/api/soverix_automation/SoverixWordFilterService';
import {SOVERIX_SENDERS, useSoverixSender} from '@app/api/soverix_automation/tests/SoverixSenderTestUtils';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import type {RecordingWorkerService} from '@app/api/test/RecordingWorkerService';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {clearWorkerDependencies, setWorkerDependencies} from '@app/api/worker/WorkerContext';
import {initializeWorkerDependencies} from '@app/api/worker/WorkerDependencies';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import type {
	SoverixCasePage,
	SoverixCaseSettingsBody,
	SoverixCaseSettingsResponse,
	SoverixCaseWarnResponse,
} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
import type {WorkerTaskHelpers} from '@pkgs/worker/src/contracts/WorkerTask';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

describe.each(SOVERIX_SENDERS)('Soverix case log channel and notifications, sent by %s', (sender) => {
	let harness: ApiTestHarness;
	let senderId: UserID;
	let worker: RecordingWorkerService;
	let owner: TestAccount;
	let member: TestAccount;
	let other: TestAccount;
	let guildId: string;
	let logId: string;
	const sendDm = vi.fn(async (_userId: bigint, _content: string) => true);

	const guild = () => createGuildID(BigInt(guildId));
	const base = () => `/guilds/${guildId}/soverix-automation/cases`;
	const call = async <T>(
		account: TestAccount,
		method: 'get' | 'put' | 'post' | 'delete',
		path: string,
		body?: object,
	) => {
		const builder = createBuilder<T & {code?: string}>(harness, account.token)[method](path);
		const {response, json} = await (body ? builder.body(body) : builder).executeRaw();
		return {status: response.status, json};
	};
	const save = (patch: Partial<SoverixCaseSettingsBody> = {}, account = owner) =>
		call<SoverixCaseSettingsResponse>(account, 'put', `${base()}/settings`, {
			enabled: true,
			retention_days: 365,
			access: {warn: [], view: [], manage: []},
			...patch,
		});
	const warn = async (body: object = {}) =>
		(
			await call<SoverixCaseWarnResponse>(owner, 'post', `${base()}/members/${member.userId}/warnings`, {
				reason: 'Spam a chatben',
				...body,
			})
		).json;
	const newest = async () => (await call<SoverixCasePage>(owner, 'get', base())).json.cases[0]!;
	const jobs = () =>
		worker.byTask('soverixCaseNotice').map(({payload}) => payload as never as SoverixCaseNoticePayload);
	const run = (payload = jobs().at(-1)!, channelService = createTestChannelService()) =>
		runSoverixCaseNotice({channelService, locks: getCacheService(), sendDm}, payload);
	const entries = async () => {
		const rows = await getChannelRepository().messages.listMessages(createChannelID(BigInt(logId)), undefined, 50);
		return rows.sort((a, b) => (a.id < b.id ? 1 : -1));
	};
	const setLogVisible = async (visible: boolean) => {
		const view = Permissions.VIEW_CHANNEL.toString();
		await createPermissionOverwrite(harness, owner.token, logId, guildId, {
			type: 0,
			allow: visible ? view : '0',
			deny: visible ? '0' : view,
		});
	};
	const nameOf = async (account: TestAccount) =>
		(await getUserRepository().findUnique(createUserID(BigInt(account.userId))))!.username;

	beforeEach(async () => {
		sendDm.mockReset().mockResolvedValue(true);
		harness = await createApiTestHarness();
		worker = recordGuildDeletions();
		const setup = await setupTestGuildWithMembers(harness, 2);
		owner = setup.owner;
		[member, other] = setup.members as [TestAccount, TestAccount];
		guildId = setup.guild.id;
		for (const account of [owner, member, other]) await ensureSessionStarted(harness, account.token);
		logId = (await createChannel(harness, owner.token, guildId, 'log')).id;
		await setLogVisible(false);
		await automation.setEnabled(true);
		await caseLog.setSwitchedOn(true);
		expect((await save({log_channel_id: logId})).json).toMatchObject({log_channel_id: logId, warnings: []});
		senderId = await useSoverixSender(harness, sender);
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		await harness?.shutdown();
	});

	test('a warning is logged with who, whom, why, and that the member was told', async () => {
		const filter = await getSoverixWordFilter(guild());
		const escalation = {enabled: true, warnings: 3, hours: 24, timeout_minutes: 60};
		await wordFilters.save(guild(), createUserID(BigInt(owner.userId)), {...filter, escalation});
		expect(await warn()).toMatchObject({notified: true, case: {notice: 'pending'}});
		expect(await run()).toBe(true);
		expect(sendDm).toHaveBeenCalledTimes(1);
		expect(sendDm.mock.calls[0]![1]).toContain('Spam a chatben');
		const [entry, ...rest] = await entries();
		expect(rest).toEqual([]);
		expect(entry!.content!.split('\n')).toEqual([
			'**Warning** · #1',
			expect.stringContaining(`Member: <@${member.userId}> (`),
			expect.stringContaining(`Moderator: <@${owner.userId}> (`),
			'Reason: Spam a chatben',
			'Counts towards the automatic timeout: yes (1/3)',
			'Notification: ✅ the member received it',
		]);
		expect((await newest()).notice).toBe('sent');
		for (let index = 0; index < 2; index++) await warn();
		await run();
		expect((await entries())[0]!.content).toContain('Action: timeout (60 min)');
	});

	test('the task of the worker sends a real message from the sender', async () => {
		setWorkerDependencies(await initializeWorkerDependencies(getSnowflakeService()));
		try {
			await warn();
			await soverixCaseNoticeTask({...jobs()[0]!}, {} as WorkerTaskHelpers);
		} finally {
			clearWorkerDependencies();
		}
		expect((await newest()).notice).toBe('sent');
		expect((await entries())[0]!.content).toContain('✅');
		const channels = await call<Array<{id: string; recipients: Array<{id: string}>}>>(
			member,
			'get',
			'/users/@me/channels',
		);
		const dm = channels.json.find(({recipients}) => recipients.some(({id}) => id === senderId.toString()));
		const messages = await call<Array<{content: string}>>(member, 'get', `/channels/${dm!.id}/messages`);
		expect(messages.json).toHaveLength(1);
		expect(messages.json[0]!.content).toContain('Spam a chatben');
	});

	test('a message that cannot be sent is told in the log and in the history', async () => {
		sendDm.mockResolvedValueOnce(false);
		await warn();
		await run();
		expect((await newest()).notice).toBe('failed');
		expect((await entries())[0]!.content).toContain('Notification: ❌');
		sendDm.mockRejectedValueOnce(new Error('broken'));
		await warn();
		await run();
		expect((await newest()).notice).toBe('failed');
		expect(await entries()).toHaveLength(2);
	});

	test('without a notification there is no message, everything else is the same', async () => {
		expect(await warn({notify: false})).toMatchObject({
			notified: false,
			outcome: {warnings: 1},
			case: {notice: 'off', counts: true},
		});
		expect(jobs()[0]!.message).toBeNull();
		await run();
		expect(sendDm).not.toHaveBeenCalled();
		expect((await entries())[0]!.content).toContain('Notification: turned off');
		expect((await newest()).notice).toBe('off');
	});

	test('without a log channel the member is told, and a silent warning needs no job', async () => {
		await save({log_channel_id: null});
		await warn({notify: false});
		expect(jobs()).toEqual([]);
		await warn();
		expect(await run()).toBe(false);
		expect(sendDm).toHaveBeenCalledTimes(1);
		expect((await newest()).notice).toBe('sent');
		expect(await entries()).toEqual([]);
	});

	test('a deleted log channel stops nothing, and the settings show it', async () => {
		await warn();
		await createBuilder(harness, owner.token).delete(`/channels/${logId}`).expect(204).execute();
		expect(await run()).toBe(false);
		expect((await newest()).notice).toBe('sent');
		expect((await save({retention_days: 180})).json).toMatchObject({log_channel_id: logId, warnings: ['log_missing']});
	});

	test('where @everyone reads the log, the reason and the moderator are left out', async () => {
		await setLogVisible(true);
		expect((await save({retention_days: 180})).json.warnings).toEqual(['log_public']);
		await warn();
		await run();
		const {content} = (await entries())[0]!;
		expect(content).toContain(`<@${member.userId}>`);
		expect(content).toContain('Notification: ✅');
		expect(content).not.toContain('Spam');
		expect(content).not.toContain(owner.userId);
		expect(content).not.toContain(await nameOf(owner));
	});

	test('the reason mentions nobody and cannot fake a line', async () => {
		await warn({reason: `@everyone <@${other.userId}>\nNotification: ok **x**`});
		await run();
		const entry = (await entries())[0]!;
		expect(entry.content).toContain('\\@everyone \\<\\@');
		expect(entry.content).not.toMatch(/^Notification: ok/mu);
		expect(entry.mentionEveryone).toBe(false);
		expect([...entry.mentionedUserIds]).toEqual([]);
	});

	test('a job that runs again sends one message and writes one entry', async () => {
		await warn();
		await run();
		await run();
		expect(sendDm).toHaveBeenCalledTimes(1);
		expect(await entries()).toHaveLength(1);
	});

	test('an entry that failed is written in the next attempt, without a second message', async () => {
		await warn();
		const channelService = createTestChannelService();
		vi.spyOn(channelService.messages.send, 'sendSystemMessage').mockRejectedValueOnce(new Error('broken'));
		await expect(run(jobs()[0], channelService)).rejects.toThrow('broken');
		// The history knows it anyway.
		expect((await newest()).notice).toBe('sent');
		await run(jobs()[0], channelService);
		expect(sendDm).toHaveBeenCalledTimes(1);
		expect(await entries()).toHaveLength(1);
		expect((await entries())[0]!.content).toContain('✅');
	});

	test('a worker that stopped while sending does not send again, and says so', async () => {
		await warn();
		await getKVClient().set(`svx:case:notice:${jobs()[0]!.id}`, 'unknown');
		await run();
		expect(sendDm).not.toHaveBeenCalled();
		expect((await newest()).notice).toBe('unknown');
		expect((await entries())[0]!.content).toContain('Notification: ❔');
	});

	test('the warning stays when nothing can be queued', async () => {
		worker.failure = () => new Error('broken');
		expect(await warn()).toMatchObject({notified: false, outcome: {warnings: 1}, case: {number: 1, notice: 'failed'}});
		expect((await newest()).notice).toBe('failed');
		expect((await call(owner, 'delete', `${base()}/1`)).status).toBe(200);
	});

	test('a case that could not be stored is still told and logged', async () => {
		vi.spyOn(caseLog, 'create').mockRejectedValueOnce(new Error('broken'));
		expect(await warn()).toMatchObject({case: null, notified: true});
		expect(await run()).toBe(true);
		expect((await entries())[0]!.content!.split('\n')[0]).toBe('**Warning**');
	});

	test('voiding is logged for a warning by hand only, and tells the member nothing', async () => {
		await warn();
		await run();
		await call(owner, 'post', `${base()}/members/${member.userId}/notes`, {text: 'titkos'});
		await call(owner, 'delete', `${base()}/2`);
		expect(jobs()).toHaveLength(1);
		await call(owner, 'delete', `${base()}/1`);
		expect(jobs()).toHaveLength(2);
		await run();
		expect(sendDm).toHaveBeenCalledTimes(1);
		expect((await entries())[0]!.content!.split('\n')).toEqual([
			'**Warning voided** · #1',
			expect.stringContaining(`Member: <@${member.userId}>`),
			expect.stringContaining(`Voided by: <@${owner.userId}>`),
			'Reason: Spam a chatben',
		]);
		// It still tells whether the member had been told.
		expect((await caseLog.get(guild(), 1))!.notice).toBe('sent');
	});

	test('a case from before this version can be read, edited and voided', async () => {
		await warn();
		const get = caseLog.get.bind(caseLog);
		vi.spyOn(caseLog, 'get').mockImplementation(async (id, number) => {
			const row = await get(id, number);
			if (row) delete row.notice;
			return row;
		});
		const {status, json} = await call<{case: {notice: unknown}}>(owner, 'delete', `${base()}/1`);
		expect([status, json.case.notice]).toEqual([200, null]);
	});

	test('nothing is logged once the case log is off', async () => {
		await warn();
		await save({enabled: false});
		expect(await run()).toBe(false);
		expect(sendDm).toHaveBeenCalledTimes(1);
		expect(await entries()).toEqual([]);
	});

	describe('the setting', () => {
		test('an older client keeps the channel, and every change is in the audit log', async () => {
			expect((await save({retention_days: 180})).json).toMatchObject({retention_days: 180, log_channel_id: logId});
			expect((await save({log_channel_id: null})).json.log_channel_id).toBeNull();
			const logs = await getGuildRepository().listAuditLogs({guildId: guild(), limit: 100});
			const changes = logs
				.filter(({actionType}) => actionType === AuditLogActionType.GUILD_UPDATE)
				.flatMap((log) => [...(log.changes ?? [])])
				.filter(({key}) => key === 'soverix_cases_log_channel_id');
			expect(changes).toHaveLength(2);
			expect(changes).toEqual(
				expect.arrayContaining([
					expect.objectContaining({new_value: logId}),
					expect.objectContaining({old_value: logId}),
				]),
			);
		});

		test('only a channel of the community where the user can write', async () => {
			const strange = await createGuild(harness, owner.token, 'Masik');
			const foreign = (await createChannel(harness, owner.token, strange.id, 'log')).id;
			expect((await save({log_channel_id: foreign})).status).toBe(400);
			await save({log_channel_id: null});
			const {id} = await createRole(harness, owner.token, guildId, {
				name: 'Manager',
				permissions: Permissions.MANAGE_GUILD.toString(),
			});
			await addMemberRole(harness, owner.token, guildId, other.userId, id);
			expect((await save({log_channel_id: logId}, other)).status).toBe(403);
			expect((await save({log_channel_id: null, retention_days: 365}, other)).status).toBe(200);
		});

		test('those who read the channel are among the log readers', async () => {
			const {id} = await createRole(harness, owner.token, guildId, {name: 'Olvaso', permissions: '0'});
			await createPermissionOverwrite(harness, owner.token, logId, id, {
				type: 0,
				allow: Permissions.VIEW_CHANNEL.toString(),
				deny: '0',
			});
			const {json} = await call<SoverixCaseSettingsResponse>(owner, 'get', `${base()}/settings`);
			expect(json.log_readers).toEqual([{role_id: id, audit_log: false, channel_ids: [logId], can_time_out: false}]);
		});
	});
});
