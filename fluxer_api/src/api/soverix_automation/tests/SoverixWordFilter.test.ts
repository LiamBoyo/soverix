// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createChannelID, createGuildID, createUserID} from '@app/api/BrandedTypes';
import {createPermissionOverwrite, sendChannelMessage} from '@app/api/channel/tests/ChannelTestUtils';
import {createTestChannelService} from '@app/api/channel/tests/CrosspostTestUtils';
import {threadsRequest} from '@app/api/channel/tests/ThreadTestUtils';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import {clearChannelThreadsTaintCacheForTesting} from '@app/api/experiment/ChannelThreadsGate';
import {recordGuildDeletions} from '@app/api/guild/tests/GuildDeletionTestUtils';
import {addMemberRole, createChannel, createRole, setupTestGuildWithMembers} from '@app/api/guild/tests/GuildTestUtils';
import {ensureSessionStarted} from '@app/api/message/tests/MessageTestUtils';
import {phraseBlocklistCache} from '@app/api/middleware/PhraseBlocklistCache';
import {getChannelRepository, getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {onSoverixAutomationGuildDeleted} from '@app/api/soverix_automation/SoverixAutomationHooks';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {soverixWordFilterCache} from '@app/api/soverix_automation/SoverixWordFilterCache';
import {
	type SoverixWordFilterLogPayload,
	sendSoverixWordFilterLog,
} from '@app/api/soverix_automation/SoverixWordFilterLog';
import {soverixWordFilterRepository as wordFilters} from '@app/api/soverix_automation/SoverixWordFilterRepository';
import {setSoverixWordFilterSwitch} from '@app/api/soverix_automation/SoverixWordFilterService';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import type {RecordingWorkerService} from '@app/api/test/RecordingWorkerService';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {ChannelTypes, Permissions} from '@fluxer/constants/src/ChannelConstants';
import {SoverixWordFilterErrorCodes as Codes} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {
	SoverixWordFilterResponse,
	SoverixWordFilterTestResponse,
	SoverixWordFilterUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

type Patch = Partial<Omit<SoverixWordFilterUpdateBody, 'entries' | 'allowed'>> & {
	add?: SoverixWordFilterUpdateBody['entries']['add'];
	change?: SoverixWordFilterUpdateBody['entries']['change'];
	remove?: Array<string>;
	allow?: Array<string>;
	disallow?: Array<string>;
};

const word = (text: string, mode: 'word' | 'prefix' | 'contains' = 'word', action: 'block' | 'log' | null = null) => ({
	text,
	mode,
	action,
});

describe('Soverix word filter', () => {
	let harness: ApiTestHarness;
	let worker: RecordingWorkerService;
	let owner: TestAccount;
	let member: TestAccount;
	let guildId: string;
	let channelId: string;

	const body = ({add, change, remove, allow, disallow, ...patch}: Patch = {}): SoverixWordFilterUpdateBody => ({
		enabled: true,
		log_channel_id: null,
		action: 'block',
		accents: true,
		exempt_moderators: true,
		exempt_role_ids: [],
		exempt_channel_ids: [],
		...patch,
		entries: {add: add ?? [], change: change ?? [], remove: remove ?? []},
		allowed: {add: allow ?? [], remove: disallow ?? []},
	});
	const path = () => `/guilds/${guildId}/soverix-automation/word-filter`;
	const save = (patch: Patch, token = owner.token) =>
		createBuilder<SoverixWordFilterResponse & {code?: string}>(harness, token)
			.put(path())
			.body(body(patch))
			.executeRaw();
	const settings = () => createBuilder<SoverixWordFilterResponse>(harness, owner.token).get(path()).execute();
	const send = (content: string, {token = member.token, channel = channelId, ...extra}: Record<string, any> = {}) =>
		threadsRequest<{id: string; code?: string}>(harness, token)
			.post(`/channels/${channel}/messages`)
			.body({content, ...extra})
			.executeRaw();
	const edit = (id: string, data: Record<string, unknown>) =>
		createBuilder<{code?: string}>(harness, member.token)
			.patch(`/channels/${channelId}/messages/${id}`)
			.body(data)
			.executeRaw();
	const contents = async (id = channelId) =>
		(await getChannelRepository().messages.listMessages(createChannelID(BigInt(id)), undefined, 100)).map(
			(row) => row.content,
		);
	const logJobs = () =>
		worker.byTask('soverixWordFilterLog').map((job) => job.payload as never as SoverixWordFilterLogPayload);
	const isBlocked = async (result: ReturnType<typeof send>) => {
		const {response, json} = await result;
		return response.status === 403 && json.code === Codes.BLOCKED;
	};

	beforeEach(async () => {
		harness = await createApiTestHarness();
		clearChannelThreadsTaintCacheForTesting();
		worker = recordGuildDeletions();
		const setup = await setupTestGuildWithMembers(harness, 1);
		owner = setup.owner;
		member = setup.members[0]!;
		guildId = setup.guild.id;
		channelId = (await createChannel(harness, owner.token, guildId, 'chat')).id;
		await ensureSessionStarted(harness, owner.token);
		await ensureSessionStarted(harness, member.token);
		await automation.setEnabled(true);
		await setSoverixWordFilterSwitch(true);
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		phraseBlocklistCache.resetForTesting();
		await harness?.shutdown();
	});

	test('needs both instance switches and the switch of the community', async () => {
		expect(await settings()).toMatchObject({enabled: false, action: 'block', accents: true, entries: [], warnings: []});
		await save({enabled: false, add: [word('szar')]});
		expect((await send('szar')).response.status).toBe(200);
		await save({});
		expect(await isBlocked(send('szar'))).toBe(true);
		await setSoverixWordFilterSwitch(false);
		expect((await send('szar')).response.status).toBe(200);
		expect((await save({})).response.status).toBe(403);
		await setSoverixWordFilterSwitch(true);
		expect(await isBlocked(send('szar'))).toBe(true);
	});

	test('blocks before the message exists, and leaves other messages alone', async () => {
		await save({add: [word('szar'), word('kurv', 'prefix')]});
		expect(await isBlocked(send('ez egy szar'))).toBe(true);
		expect(await isBlocked(send('azok a kurvák'))).toBe(true);
		for (const text of ['mesz arany', 'a szár', 'szarvas']) expect((await send(text)).response.status).toBe(200);
		expect((await contents()).sort()).toEqual(['a szár', 'mesz arany', 'szarvas']);
		expect(logJobs()).toEqual([]);
	});

	test('does not use up the slowmode of the channel', async () => {
		await save({add: [word('szar')]});
		await createBuilder(harness, owner.token)
			.patch(`/channels/${channelId}`)
			.body({type: ChannelTypes.GUILD_TEXT, rate_limit_per_user: 60})
			.expect(200)
			.execute();
		expect(await isBlocked(send('szar'))).toBe(true);
		expect((await send('jó')).response.status).toBe(200);
	});

	test('checks embeds, polls and forwarded messages too', async () => {
		const clean = await createChannel(harness, owner.token, guildId, 'exempt');
		await save({add: [word('szar')], exempt_channel_ids: [clean.id]});
		expect(await isBlocked(send('', {embeds: [{description: 'szar'}]}))).toBe(true);
		const poll = {
			question: {text: 'Milyen?'},
			answers: [{poll_media: {text: 'jó'}}, {poll_media: {text: 'szar'}}],
			duration: 24,
		};
		expect(await isBlocked(send('', {poll}))).toBe(true);
		const source = await sendChannelMessage(harness, member.token, clean.id, 'szar');
		const forward = {message_reference: {type: 1, channel_id: clean.id, message_id: source.id, guild_id: guildId}};
		expect(await isBlocked(send('', forward))).toBe(true);
		expect(await contents()).toEqual([]);
	});

	test('blocks an edit, but an older message can still be edited around it', async () => {
		const {json} = await send('szar');
		const other = (await send('szép')).json;
		await save({add: [word('szar')]});
		expect(await isBlocked(edit(other.id, {content: 'szar'}) as never)).toBe(true);
		expect((await edit(other.id, {content: 'jó'})).response.status).toBe(200);
		expect((await edit(json.id, {content: 'szar'})).response.status).toBe(200);
		expect((await edit(json.id, {flags: 4})).response.status).toBe(200);
		expect((await contents()).sort()).toEqual(['jó', 'szar']);
	});

	test('blocks a forum post before its thread exists', async () => {
		const forum = await threadsRequest<{id: string}>(harness, owner.token)
			.post(`/guilds/${guildId}/channels`)
			.body({name: 'forum', type: ChannelTypes.GUILD_FORUM})
			.execute();
		await save({add: [word('szar')]});
		const post = (content: string) =>
			threadsRequest<{id: string; code?: string}>(harness, member.token)
				.post(`/channels/${forum.id}/threads`)
				.body({name: 'post', message: {content}})
				.executeRaw();
		const channels = async () =>
			(await getChannelRepository().channelData.listGuildChannels(createGuildID(BigInt(guildId)), 'complete')).length;
		const before = await channels();
		expect(await isBlocked(post('szar'))).toBe(true);
		expect(await channels()).toBe(before);
		const created = await post('szép');
		expect(created.response.status).toBe(201);
		// The parent channel makes its threads exempt.
		expect(await isBlocked(send('szar', {channel: created.json.id}))).toBe(true);
		await save({exempt_channel_ids: [forum.id]});
		expect((await send('szar', {channel: created.json.id})).response.status).toBe(200);
		expect((await post('szar')).response.status).toBe(201);
	});

	test('exempts moderators, roles and channels', async () => {
		const role = await createRole(harness, owner.token, guildId, {name: 'trusted'});
		const moderators = await createRole(harness, owner.token, guildId, {
			name: 'mods',
			permissions: Permissions.MANAGE_MESSAGES.toString(),
		});
		await save({add: [word('szar')]});
		expect((await send('szar', {token: owner.token})).response.status).toBe(200);
		await save({exempt_moderators: false});
		expect(await isBlocked(send('szar', {token: owner.token}))).toBe(true);
		await save({exempt_role_ids: [role.id]});
		expect(await isBlocked(send('szar'))).toBe(true);
		await addMemberRole(harness, owner.token, guildId, member.userId, role.id);
		expect((await send('szar')).response.status).toBe(200);
		await save({exempt_channel_ids: [channelId]});
		expect((await send('szar')).response.status).toBe(200);
		await save({});
		expect(await isBlocked(send('szar'))).toBe(true);
		await addMemberRole(harness, owner.token, guildId, member.userId, moderators.id);
		expect((await send('szar')).response.status).toBe(200);
	});

	test('writes log messages as the system account, without the text, a ping or a word that everyone could read', async () => {
		const log = (await createChannel(harness, owner.token, guildId, 'log')).id;
		await save({log_channel_id: log, add: [word('szar'), word('alma', 'word', 'log')]});
		expect(await isBlocked(send('titkos szar szöveg'))).toBe(true);
		const passed = await send('piros alma');
		expect(passed.response.status).toBe(200);
		await vi.waitFor(() => expect(logJobs()).toHaveLength(2));
		const jobs = logJobs();
		expect(JSON.stringify(jobs)).not.toMatch(/titkos|szöveg|piros/u);
		expect(jobs[0]).toMatchObject({rule: 's**r', full_rule: 'szar', found: 'szar', action: 'block', message_id: null});
		expect(jobs[1]).toMatchObject({rule: 'a**a', action: 'log', message_id: passed.json.id});

		const users = getUserRepository();
		await users.patchUpsert(createUserID(BigInt(owner.userId)), {locale: 'hu'});
		for (const job of jobs) expect(await sendSoverixWordFilterLog(createTestChannelService(), job)).toBe(true);
		const rows = await getChannelRepository().messages.listMessages(createChannelID(BigInt(log)), undefined, 10);
		const [first, second] = rows.sort((a, b) => (a.id < b.id ? -1 : 1));
		expect(first!.authorId).toBe(SYSTEM_USER_ID);
		expect([...first!.mentionedUserIds]).toEqual([]);
		expect(first!.content).toContain(`**Szófigyelő** · <@${member.userId}>`);
		expect(first!.content).toContain(`Csatorna: <#${channelId}>`);
		expect(first!.content).toContain('Szabály: `s**r` (pontos szó)');
		expect(first!.content).toContain('üzenet blokkolva');
		// @everyone can read this channel.
		expect(rows.map(({content}) => content).join()).not.toMatch(/szar|alma|Találat/u);
		expect(second!.content).toContain('csak naplózva');
		expect(second!.content).toContain(`/channels/${guildId}/${channelId}/${passed.json.id}`);
	});

	test('logs at most five matches of a member in a minute', async () => {
		const log = (await createChannel(harness, owner.token, guildId, 'log')).id;
		await save({log_channel_id: log, add: [word('szar')]});
		for (let count = 0; count < 7; count++) expect(await isBlocked(send('szar'))).toBe(true);
		await vi.waitFor(() => expect(logJobs()).toHaveLength(5));
		expect(logJobs().filter(({last}) => last)).toHaveLength(1);
	});

	test('lets messages through when the filter itself fails', async () => {
		await save({add: [word('szar')]});
		vi.spyOn(soverixWordFilterCache, 'get').mockImplementation(() => {
			throw new Error('broken');
		});
		expect((await send('szar')).response.status).toBe(200);
	});

	test('changes, removes and merges entries', async () => {
		await save({add: [word('szar'), word('SZAR', 'prefix'), word('alma')], allow: ['szarvas', 'Szarvas']});
		const {entries, allowed} = await settings();
		expect(entries.map(({text, mode}) => [text, mode])).toEqual([
			['szar', 'prefix'],
			['alma', 'word'],
		]);
		expect(allowed.map(({text}) => text)).toEqual(['szarvas']);
		expect((await send('szarvas')).response.status).toBe(200);
		expect(await isBlocked(send('szarok'))).toBe(true);
		await save({
			change: [{id: entries[0]!.id, mode: 'word', action: null}],
			remove: [entries[1]!.id],
			disallow: [allowed[0]!.id],
		});
		expect((await settings()).entries).toEqual([{...entries[0], mode: 'word'}]);
		expect((await settings()).allowed).toEqual([]);
	});

	test('refuses what cannot work', async () => {
		const code = async (patch: Patch, token?: string) => (await save(patch, token)).json.code;
		expect(await code({add: [word('ab', 'contains')]})).toBe(Codes.ENTRY_INVALID);
		expect(await code({add: [word('alma', 'word', 'log')]})).toBe(Codes.LOG_CHANNEL_NEEDED);
		expect(await code({exempt_role_ids: [guildId]})).toBe(Codes.EXEMPTION_INVALID);
		expect(await code({exempt_channel_ids: ['123']})).toBe(Codes.EXEMPTION_INVALID);
		expect(await code({log_channel_id: '123'})).toBe(Codes.CHANNEL_UNAVAILABLE);
		const many = Array.from({length: 400}, (_, index) => word(`x${index}`));
		expect((await save({add: many})).response.status).toBe(200);
		expect(await code({add: many.map(({text}) => word(`${text}y`))})).toBe(Codes.TOO_MANY);
		expect((await save({}, member.token)).response.status).toBe(403);
		const outsider = await createTestAccount(harness);
		expect(
			(await createBuilder(harness, outsider.token).get(path()).executeRaw()).response.status,
		).toBeGreaterThanOrEqual(400);
	});

	test('a manager cannot log to a channel they cannot write to, and a public log gives a warning', async () => {
		const log = (await createChannel(harness, owner.token, guildId, 'log')).id;
		const managers = await createRole(harness, owner.token, guildId, {
			name: 'managers',
			permissions: Permissions.MANAGE_GUILD.toString(),
		});
		await addMemberRole(harness, owner.token, guildId, member.userId, managers.id);
		expect((await save({log_channel_id: log})).json.warnings).toEqual(['log_public']);
		await createPermissionOverwrite(harness, owner.token, log, guildId, {
			type: 0,
			allow: '0',
			deny: Permissions.VIEW_CHANNEL.toString(),
		});
		expect((await settings()).warnings).toEqual([]);
		await save({log_channel_id: null});
		expect((await save({log_channel_id: log}, member.token)).json.code).toBe(Codes.CHANNEL_FORBIDDEN);
	});

	test('records every change in the audit log with masked words', async () => {
		await save({add: [word('szar'), word('kurva', 'prefix')], allow: ['szarvas']});
		const [first] = (await settings()).entries;
		await save({accents: false, exempt_channel_ids: [channelId], remove: [first!.id]});
		await save({accents: false, exempt_channel_ids: [channelId]});
		const logs = (await getGuildRepository().listAuditLogs({guildId: createGuildID(BigInt(guildId)), limit: 50}))
			.filter((log) => log.actionType === AuditLogActionType.GUILD_UPDATE)
			.sort((a, b) => (a.logId < b.logId ? -1 : 1))
			.map((log) => log.changes as unknown as Array<{key: string; new_value: unknown}>);
		expect(logs).toHaveLength(2);
		const values = (index: number) => Object.fromEntries(logs[index]!.map((change) => [change.key, change.new_value]));
		expect(values(0)).toMatchObject({
			soverix_words_enabled: true,
			soverix_words_added: 's**r (word), k***a (prefix)',
			soverix_words_allowed: 'szarvas',
		});
		expect(values(1)).toEqual({
			soverix_words_accents: false,
			soverix_words_exempt_channel_ids: [channelId],
			soverix_words_removed: 's**r (word)',
		});
	});

	test('tests a text against the unsaved settings', async () => {
		await save({add: [word('alma')]});
		const tryOut = async (text: string, patch: Patch) =>
			createBuilder<SoverixWordFilterTestResponse>(harness, owner.token)
				.post(`${path()}/test`)
				.body({text, settings: body(patch)})
				.execute();
		const result = await tryOut('faaasz és alma', {add: [word('fasz', 'word', 'log')]});
		expect(result.action).toBe('block');
		expect(result.matches).toEqual([
			{text: 'alma', mode: 'word', action: 'block', timeout_minutes: null, form: 'plain'},
			{text: 'fasz', mode: 'word', action: 'log', timeout_minutes: null, form: 'repeat'},
		]);
		expect(result.forms).toContainEqual({form: 'repeat', text: 'fasz és alma'});
		expect(await tryOut('szár', {add: [word('szar')]})).toMatchObject({action: null, matches: []});
		expect(await tryOut('szár', {add: [word('szar')], accents: false})).toMatchObject({action: 'block'});
		expect((await settings()).entries).toHaveLength(1);
		expect(await contents()).toEqual([]);
	});

	test('a word that the instance bans later does not block other changes', async () => {
		await save({add: [word('tiltottszó')]});
		phraseBlocklistCache.add('tiltottszó');
		expect((await save({accents: false})).response.status).toBe(200);
		expect((await save({add: [word('tiltottszó')]})).response.status).toBe(403);
	});

	test('forgets a deleted community', async () => {
		await save({add: [word('szar')]});
		const id = createGuildID(BigInt(guildId));
		expect(await wordFilters.get(id)).not.toBeNull();
		await onSoverixAutomationGuildDeleted(id);
		expect(await wordFilters.get(id)).toBeNull();
	});
});
