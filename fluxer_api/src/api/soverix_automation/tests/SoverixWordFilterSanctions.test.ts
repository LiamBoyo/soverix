// SPDX-License-Identifier: AGPL-3.0-or-later

import type {TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createChannelID, createGuildID, createUserID} from '@app/api/BrandedTypes';
import {createTestChannelService} from '@app/api/channel/tests/CrosspostTestUtils';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import {recordGuildDeletions} from '@app/api/guild/tests/GuildDeletionTestUtils';
import {addMemberRole, createChannel, createRole, setupTestGuildWithMembers} from '@app/api/guild/tests/GuildTestUtils';
import {ensureSessionStarted} from '@app/api/message/tests/MessageTestUtils';
import {getGatewayService, getKVClient} from '@app/api/middleware/ServiceRegistry';
import {getChannelRepository, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {
	type SoverixWordFilterLogPayload,
	sendSoverixWordFilterLog,
} from '@app/api/soverix_automation/SoverixWordFilterLog';
import {soverixWordFilterRepository as wordFilters} from '@app/api/soverix_automation/SoverixWordFilterRepository';
import {timeOutSoverixMember} from '@app/api/soverix_automation/SoverixWordFilterSanctions';
import {setSoverixWordFilterSwitch} from '@app/api/soverix_automation/SoverixWordFilterService';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import type {RecordingWorkerService} from '@app/api/test/RecordingWorkerService';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {
	SoverixWordFilterErrorCodes as Codes,
	type SoverixWordFilterAction,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {
	SoverixWordFilterResponse,
	SoverixWordFilterUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

type Patch = Partial<Omit<SoverixWordFilterUpdateBody, 'entries' | 'allowed'>> & {
	entries?: Partial<SoverixWordFilterUpdateBody['entries']>;
	allowed?: Partial<SoverixWordFilterUpdateBody['allowed']>;
};

interface SendResult {
	id?: string;
	code?: string;
	warnings?: number | null;
	warning_limit?: number | null;
	timeout_minutes?: number | null;
}

const MINUTE = 60_000;
const rule = (text: string, action: SoverixWordFilterAction | null = null, timeout_minutes?: number | null) => ({
	text,
	mode: 'word' as const,
	action,
	timeout_minutes,
});
const ESCALATION = {enabled: true, warnings: 3, hours: 24, timeout_minutes: 60};

describe('Soverix word filter sanctions', () => {
	let harness: ApiTestHarness;
	let worker: RecordingWorkerService;
	let owner: TestAccount;
	let member: TestAccount;
	let manager: TestAccount;
	let guildId: string;
	let channelId: string;

	const guild = () => createGuildID(BigInt(guildId));
	const idOf = (account: TestAccount) => createUserID(BigInt(account.userId));
	const path = () => `/guilds/${guildId}/soverix-automation/word-filter`;
	const save = ({entries, allowed, ...patch}: Patch, token = owner.token) =>
		createBuilder<SoverixWordFilterResponse & {code?: string}>(harness, token)
			.put(path())
			.body({
				enabled: true,
				log_channel_id: null,
				action: 'block',
				accents: true,
				exempt_moderators: false,
				exempt_role_ids: [],
				exempt_channel_ids: [],
				...patch,
				entries: {add: [], change: [], remove: [], ...entries},
				allowed: {add: [], remove: [], ...allowed},
			})
			.executeRaw();
	const settings = () => createBuilder<SoverixWordFilterResponse>(harness, owner.token).get(path()).execute();
	const send = async (content: string, account = member, nonce?: string) => {
		const {response, json} = await createBuilder<SendResult>(harness, account.token)
			.post(`/channels/${channelId}/messages`)
			.body({content, ...(nonce ? {nonce} : {})})
			.executeRaw();
		return {status: response.status, ...json};
	};
	const timeoutOf = async (account = member) =>
		(await getGuildRepository().getMember(guild(), idOf(account)))?.communicationDisabledUntil ?? null;
	const setTimeoutOf = async (until: Date) => {
		const row = (await getGuildRepository().getMember(guild(), idOf(member)))!.toRow();
		await getGuildRepository().upsertMember({...row, communication_disabled_until: until}, row);
	};
	const expectTimeout = async (minutes: number, account = member) => {
		const left = (await timeoutOf(account))!.getTime() - Date.now();
		expect(left).toBeGreaterThan((minutes - 1) * MINUTE);
		expect(left).toBeLessThanOrEqual(minutes * MINUTE);
	};
	const giveRole = async (account: TestAccount, permissions: bigint) => {
		const role = await createRole(harness, owner.token, guildId, {
			name: 'role',
			permissions: permissions.toString(),
		});
		await addMemberRole(harness, owner.token, guildId, account.userId, role.id);
		return role.id;
	};
	const audits = async (type: AuditLogActionType) =>
		(await getGuildRepository().listAuditLogs({guildId: guild(), limit: 50})).filter((log) => log.actionType === type);

	beforeEach(async () => {
		harness = await createApiTestHarness();
		worker = recordGuildDeletions();
		const setup = await setupTestGuildWithMembers(harness, 2);
		owner = setup.owner;
		member = setup.members[0]!;
		manager = setup.members[1]!;
		guildId = setup.guild.id;
		channelId = (await createChannel(harness, owner.token, guildId, 'chat')).id;
		for (const account of [owner, member, manager]) await ensureSessionStarted(harness, account.token);
		await automation.setEnabled(true);
		await setSoverixWordFilterSwitch(true);
	});
	afterEach(async () => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		await harness?.shutdown();
	});

	test('the escalation is off by default, and warnings alone never time out', async () => {
		expect(await settings()).toMatchObject({
			timeout_minutes: 60,
			escalation: {enabled: false, warnings: 3, hours: 24, timeout_minutes: 60},
		});
		await save({entries: {add: [rule('szar', 'warn')]}});
		for (let count = 1; count <= 4; count++) {
			expect(await send('szar')).toMatchObject({
				status: 403,
				code: Codes.BLOCKED,
				warnings: count,
				warning_limit: null,
				timeout_minutes: null,
			});
		}
		expect(await timeoutOf()).toBeNull();
	});

	test('a plain block is no warning', async () => {
		await save({escalation: ESCALATION, entries: {add: [rule('szar'), rule('alma', 'warn')]}});
		for (let count = 0; count < 4; count++) expect(await send('szar')).not.toHaveProperty('warnings');
		expect(await send('alma')).toMatchObject({warnings: 1, warning_limit: 3});
	});

	test('the third warning is a timeout, and then the counting starts again', async () => {
		await save({escalation: ESCALATION, entries: {add: [rule('szar', 'warn')]}});
		expect(await send('szar')).toMatchObject({warnings: 1, warning_limit: 3, timeout_minutes: null});
		expect(await send('szar')).toMatchObject({warnings: 2, timeout_minutes: null});
		expect(await timeoutOf()).toBeNull();
		expect(await send('szar')).toMatchObject({code: Codes.BLOCKED, warnings: 3, timeout_minutes: 60});
		await expectTimeout(60);
		const next = await send('hello');
		expect(next.status).toBe(403);
		expect(next.code).not.toBe(Codes.BLOCKED);
		await setTimeoutOf(new Date(Date.now() - 1000));
		expect(await send('szar')).toMatchObject({warnings: 1, timeout_minutes: null});
	});

	test('a warning ends with its window', async () => {
		await save({escalation: ESCALATION, entries: {add: [rule('szar', 'warn')]}});
		await send('szar');
		await send('szar');
		const key = `svx:wf:warn:${guildId}:${member.userId}`;
		const kv = getKVClient();
		expect(await kv.ttl(key)).toBeGreaterThan(23 * 3600);
		const [oldest] = await kv.zrangebyscore(key, '-inf', '+inf');
		await kv.zadd(key, Date.now() - 25 * 60 * MINUTE, oldest!);
		expect(await send('szar')).toMatchObject({warnings: 2, timeout_minutes: null});
		expect(await timeoutOf()).toBeNull();
	});

	test('the same message sent again is one warning', async () => {
		await save({escalation: ESCALATION, entries: {add: [rule('szar', 'warn')]}});
		expect(await send('szar', member, '111')).toMatchObject({warnings: 1});
		const again = await send('szar', member, '111');
		expect(again.code).toBe(Codes.BLOCKED);
		expect(again).not.toHaveProperty('warnings');
		// A reused nonce with another text is another message.
		expect(await send('nagyon szar', member, '111')).toMatchObject({warnings: 2});
	});

	test('an edit is punished too, the same edit once', async () => {
		const {id} = await send('hello');
		await save({escalation: ESCALATION, entries: {add: [rule('szar', 'warn')]}});
		const edit = async () =>
			(
				await createBuilder<SendResult>(harness, member.token)
					.patch(`/channels/${channelId}/messages/${id}`)
					.body({content: 'szar'})
					.executeRaw()
			).json;
		expect(await edit()).toMatchObject({code: Codes.BLOCKED, warnings: 1});
		expect(await edit()).not.toHaveProperty('warnings');
	});

	test('times out with the length of the rule, tells the members and writes the audit log', async () => {
		await save({timeout_minutes: 10, entries: {add: [rule('szar', 'timeout'), rule('kurva', 'timeout', 1440)]}});
		const dispatch = vi.spyOn(getGatewayService(), 'dispatchGuild');
		expect(await send('titkos szar')).toMatchObject({code: Codes.BLOCKED, warnings: null, timeout_minutes: 10});
		await expectTimeout(10);
		const update = dispatch.mock.calls.map(([call]) => call).find((call) => call.event === 'GUILD_MEMBER_UPDATE');
		expect(update?.data).toMatchObject({communication_disabled_until: (await timeoutOf())!.toISOString()});
		const [entry] = await audits(AuditLogActionType.MEMBER_UPDATE);
		expect(entry).toMatchObject({userId: SYSTEM_USER_ID, targetId: member.userId});
		expect(JSON.stringify(entry!.changes)).toContain('communication_disabled_until');
		expect(JSON.stringify([entry!.changes, entry!.reason])).not.toMatch(/szar|titkos/u);
		await setTimeoutOf(new Date(Date.now() - 1000));
		expect(await send('kurva')).toMatchObject({timeout_minutes: 1440});
		await expectTimeout(1440);
	});

	test('keeps a longer timeout and lengthens a shorter one', async () => {
		const long = new Date(Date.now() + 600 * MINUTE);
		await setTimeoutOf(long);
		expect(await timeOutSoverixMember(guild(), idOf(member), 60)).toBe('kept');
		expect(await timeoutOf()).toEqual(long);
		expect(await audits(AuditLogActionType.MEMBER_UPDATE)).toHaveLength(0);
		await setTimeoutOf(new Date(Date.now() + 5 * MINUTE));
		expect(await timeOutSoverixMember(guild(), idOf(member), 60)).toBe('applied');
		await expectTimeout(60);
	});

	test('never times out the owner or an administrator, but blocks their message', async () => {
		await giveRole(manager, Permissions.ADMINISTRATOR);
		await save({
			escalation: {...ESCALATION, warnings: 2},
			entries: {add: [rule('szar', 'timeout'), rule('alma', 'warn')]},
		});
		for (const account of [owner, manager]) {
			expect(await send('szar', account)).toMatchObject({code: Codes.BLOCKED, timeout_minutes: null});
			await send('alma', account);
			expect(await send('alma', account)).toMatchObject({code: Codes.BLOCKED, warnings: 2, timeout_minutes: null});
			expect(await timeoutOf(account)).toBeNull();
			expect((await send('hello', account)).status).toBe(200);
		}
	});

	test('a sanction that fails still blocks', async () => {
		await save({entries: {add: [rule('szar', 'timeout')]}});
		vi.spyOn(getGuildRepository(), 'upsertMember').mockRejectedValue(new Error('database'));
		expect(await send('szar')).toMatchObject({code: Codes.BLOCKED, timeout_minutes: null});
		expect(await timeoutOf()).toBeNull();
	});

	test('only who can time out members can make the filter do it', async () => {
		await giveRole(manager, Permissions.MANAGE_GUILD);
		const code = async (patch: Patch) => (await save(patch, manager.token)).json.code;
		expect(await code({entries: {add: [rule('alma', 'warn'), rule('korte')]}})).toBeUndefined();
		expect(await code({entries: {add: [rule('szar', 'timeout')]}})).toBe(Codes.TIMEOUT_FORBIDDEN);
		expect(await code({action: 'timeout'})).toBe(Codes.TIMEOUT_FORBIDDEN);
		expect(await code({timeout_minutes: 5})).toBe(Codes.TIMEOUT_FORBIDDEN);
		expect(await code({escalation: ESCALATION})).toBe(Codes.TIMEOUT_FORBIDDEN);
		// Also while the filter is off: somebody else could turn it on later without noticing.
		expect(await code({enabled: false, entries: {add: [rule('szar', 'timeout')]}})).toBe(Codes.TIMEOUT_FORBIDDEN);
		expect((await settings()).entries).toHaveLength(2);
		await giveRole(manager, Permissions.MODERATE_MEMBERS);
		expect(await code({escalation: ESCALATION, entries: {add: [rule('szar', 'timeout', 5)]}})).toBeUndefined();
	});

	test('without that permission timeouts can be taken away, but not reach more members', async () => {
		await giveRole(manager, Permissions.MANAGE_GUILD);
		await save({
			escalation: ESCALATION,
			exempt_channel_ids: [channelId],
			entries: {add: [rule('szar', 'timeout'), rule('alma', 'warn')]},
			allowed: {add: ['szarvas']},
		});
		const {entries, allowed} = await settings();
		const [timeout, warn] = entries;
		const kept = {exempt_channel_ids: [channelId]};
		const code = async (patch: Patch) => (await save({...kept, ...patch}, manager.token)).json.code;
		expect(await code({exempt_channel_ids: []})).toBe(Codes.TIMEOUT_FORBIDDEN);
		expect(await code({accents: false})).toBe(Codes.TIMEOUT_FORBIDDEN);
		expect(await code({allowed: {remove: [allowed[0]!.id]}})).toBe(Codes.TIMEOUT_FORBIDDEN);
		expect(await code({entries: {add: [rule('korte', 'warn')]}})).toBe(Codes.TIMEOUT_FORBIDDEN);
		const change = (id: string, minutes: number | null) => ({
			change: [{id, mode: 'word' as const, action: 'timeout' as const, timeout_minutes: minutes}],
		});
		expect(await code({entries: change(timeout!.id, 600)})).toBe(Codes.TIMEOUT_FORBIDDEN);
		expect(await code({entries: change(warn!.id, null)})).toBe(Codes.TIMEOUT_FORBIDDEN);
		expect(await code({entries: {add: [rule('korte')]}})).toBeUndefined();
		expect(await code({enabled: false})).toBeUndefined();
		expect(await code({})).toBe(Codes.TIMEOUT_FORBIDDEN);
		expect(await code({enabled: false, escalation: {...ESCALATION, enabled: false}})).toBeUndefined();
		expect(await code({enabled: false, entries: {remove: [timeout!.id]}})).toBeUndefined();
		expect(await code({})).toBeUndefined();
	});

	test('an older client keeps the settings it does not know', async () => {
		await save({timeout_minutes: 30, escalation: ESCALATION, entries: {add: [rule('szar', 'timeout', 5)]}});
		const [entry] = (await settings()).entries;
		await save({entries: {change: [{id: entry!.id, mode: 'prefix', action: 'timeout'}]}});
		expect(await settings()).toMatchObject({
			timeout_minutes: 30,
			escalation: ESCALATION,
			entries: [{mode: 'prefix', action: 'timeout', timeout_minutes: 5}],
		});
	});

	test('the first version of the filter reads a sanction as a block', async () => {
		await save({
			action: 'warn',
			entries: {add: [rule('szar', 'timeout'), rule('alma', 'log')]},
			log_channel_id: channelId,
		});
		const stored = JSON.parse((await wordFilters.get(guild()))!.settings);
		expect(stored.action).toBe('block');
		expect(stored.entries.map(({action}: {action: string}) => action)).toEqual(['block', 'log']);
		expect(await settings()).toMatchObject({action: 'warn', entries: [{action: 'timeout'}, {action: 'log'}]});
	});

	test('refuses impossible values', async () => {
		const status = async (patch: Patch) => (await save(patch)).response.status;
		expect(await status({timeout_minutes: 0})).toBe(400);
		expect(await status({timeout_minutes: 28 * 1440 + 1})).toBe(400);
		expect(await status({escalation: {...ESCALATION, warnings: 1}})).toBe(400);
		expect(await status({escalation: {...ESCALATION, hours: 30 * 24 + 1}})).toBe(400);
		expect(await status({entries: {add: [rule('szar', 'timeout', -5)]}})).toBe(400);
	});

	test('records the sanctions in the audit log with masked words', async () => {
		await save({timeout_minutes: 30, escalation: ESCALATION, entries: {add: [rule('szar', 'timeout', 5)]}});
		const [entry] = await audits(AuditLogActionType.GUILD_UPDATE);
		const changes = entry!.changes as unknown as Array<{key: string; new_value: unknown}>;
		expect(Object.fromEntries(changes.map((change) => [change.key, change.new_value]))).toMatchObject({
			soverix_words_timeout_minutes: 30,
			soverix_words_escalation: 'on 3/24/60',
			soverix_words_added: 's**r (word, timeout 5)',
		});
	});

	test('the log says what happened to the member', async () => {
		const log = (await createChannel(harness, owner.token, guildId, 'log')).id;
		await save({
			log_channel_id: log,
			escalation: {...ESCALATION, warnings: 2},
			entries: {add: [rule('szar', 'timeout'), rule('alma', 'warn')]},
		});
		await send('alma');
		await send('alma');
		await send('szar', owner);
		await vi.waitFor(() => expect(worker.byTask('soverixWordFilterLog')).toHaveLength(3));
		await save({log_channel_id: log, escalation: {...ESCALATION, enabled: false}});
		await send('alma', manager);
		await vi.waitFor(() => expect(worker.byTask('soverixWordFilterLog')).toHaveLength(4));
		for (const job of worker.byTask('soverixWordFilterLog')) {
			await sendSoverixWordFilterLog(createTestChannelService(), job.payload as never as SoverixWordFilterLogPayload);
		}
		const text = (await getChannelRepository().messages.listMessages(createChannelID(BigInt(log)), undefined, 10))
			.map(({content}) => content)
			.join('\n');
		expect(text).toContain('Action: message blocked\nWarning: 1/2');
		expect(text).toContain('Action: message blocked, timeout (60 min)\nWarning: 2/2');
		expect(text).toMatch(/Warning: 1$/mu);
		expect(text).toContain('no timeout, the owner and administrators are never timed out');
	});
});
