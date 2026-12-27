// SPDX-License-Identifier: AGPL-3.0-or-later

import type {TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createChannelID, createGuildID, createUserID} from '@app/api/BrandedTypes';
import {loadFixture, sendMessageWithAttachments} from '@app/api/channel/tests/AttachmentTestUtils';
import {createPermissionOverwrite, sendChannelMessage} from '@app/api/channel/tests/ChannelTestUtils';
import {createTestChannelService} from '@app/api/channel/tests/CrosspostTestUtils';
import {threadsRequest} from '@app/api/channel/tests/ThreadTestUtils';
import {recordGuildDeletions} from '@app/api/guild/tests/GuildDeletionTestUtils';
import {addMemberRole, createChannel, createRole, setupTestGuildWithMembers} from '@app/api/guild/tests/GuildTestUtils';
import {ensureSessionStarted} from '@app/api/message/tests/MessageTestUtils';
import {getCacheService, getChannelRepository, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {runSoverixCaseNotice, type SoverixCaseNoticePayload} from '@app/api/soverix_automation/SoverixCaseNotice';
import {toSoverixQuoteText} from '@app/api/soverix_automation/SoverixCaseQuote';
import {soverixCaseRepository as caseLog} from '@app/api/soverix_automation/SoverixCaseRepository';
import {exportSoverixCases} from '@app/api/soverix_automation/SoverixCaseRetention';
import {soverixWordFilterRepository as wordFilters} from '@app/api/soverix_automation/SoverixWordFilterRepository';
import {getSoverixWordFilter} from '@app/api/soverix_automation/SoverixWordFilterService';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import type {RecordingWorkerService} from '@app/api/test/RecordingWorkerService';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {ChannelTypes, Permissions} from '@fluxer/constants/src/ChannelConstants';
import {SoverixCaseErrorCodes as Codes} from '@fluxer/constants/src/SoverixCaseConstants';
import type {
	SoverixCase,
	SoverixCasePage,
	SoverixCaseSettingsBody,
	SoverixCaseSettingsResponse,
	SoverixCaseVoidResponse,
	SoverixCaseWarnPreview,
	SoverixCaseWarnResponse,
} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';

const VIEW = Permissions.VIEW_CHANNEL.toString();
const DAY = 86_400_000;

describe('quote text', () => {
	test('names nobody, keeps emoji names, and is one line of plain text', () => {
		expect(toSoverixQuoteText('szia <@123> <@!5>\n<@&9> <#77> <a:hi:12> </ban:3>')).toBe(
			'szia @\u2026 @\u2026 @\u2026 #\u2026 :hi: /ban',
		);
		expect(toSoverixQuoteText('<@\u200b123>')).toBe('@\u2026');
	});
	test('has at most 200 characters, and cuts no emoji in two', () => {
		const text = toSoverixQuoteText('\u{1f600}'.repeat(300));
		expect(Array.from(text)).toHaveLength(200);
		expect(text.endsWith('\u{1f600}\u2026')).toBe(true);
		expect(toSoverixQuoteText('a'.repeat(200))).toBe('a'.repeat(200));
	});
});

describe('Soverix warnings about a message', () => {
	let harness: ApiTestHarness;
	let worker: RecordingWorkerService;
	let owner: TestAccount;
	let member: TestAccount;
	/** May only warn. */
	let jr: TestAccount;
	/** Reads the history, but not the private channel. */
	let mod: TestAccount;
	let guildId: string;
	let openId: string;
	let secretId: string;
	let logId: string;
	let roles: {jr: string; mod: string};
	let dms: Array<string>;

	const guild = () => createGuildID(BigInt(guildId));
	const base = () => `/guilds/${guildId}/soverix-automation/cases`;
	const call = async <T>(
		account: TestAccount,
		method: 'get' | 'put' | 'post' | 'patch' | 'delete',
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
			access: {warn: [roles.jr], view: [roles.mod], manage: []},
			...patch,
		});
	const say = async (channelId: string, content: string, account = member) => ({
		channel_id: channelId,
		message_id: (await sendChannelMessage(harness, account.token, channelId, content)).id,
	});
	type Ref = Awaited<ReturnType<typeof say>>;
	const warn = (message?: Ref & {quote?: boolean}, account = owner, patch: object = {}) =>
		call<SoverixCaseWarnResponse>(account, 'post', `${base()}/members/${member.userId}/warnings`, {
			reason: 'Spam',
			message,
			...patch,
		});
	const preview = async (account = owner, ref?: Ref, target = member) =>
		await call<SoverixCaseWarnPreview>(
			account,
			'get',
			`${base()}/members/${target.userId}/warnings/preview${ref ? `?channel_id=${ref.channel_id}&message_id=${ref.message_id}` : ''}`,
		);
	const newest = async (account = owner) => (await call<SoverixCasePage>(account, 'get', base())).json.cases[0]!;
	const logged = async (job = -1) => {
		await runSoverixCaseNotice(
			{
				channelService: createTestChannelService(),
				locks: getCacheService(),
				sendDm: async (_id, content) => dms.push(content) > 0,
			},
			worker.byTask('soverixCaseNotice').at(job)!.payload as never as SoverixCaseNoticePayload,
		);
		const rows = await getChannelRepository().messages.listMessages(createChannelID(BigInt(logId)), undefined, 50);
		return rows.sort((a, b) => (a.id < b.id ? 1 : -1))[0]!.content!;
	};
	const overwrite = (channelId: string, id: string, allow: string, deny: string, type: 0 | 1 = 0) =>
		createPermissionOverwrite(harness, owner.token, channelId, id, {type, allow, deny});
	const escalate = async (warnings: number) =>
		await wordFilters.save(guild(), createUserID(BigInt(owner.userId)), {
			...(await getSoverixWordFilter(guild())),
			escalation: {enabled: true, warnings, hours: 24, timeout_minutes: 60},
		});

	beforeEach(async () => {
		dms = [];
		harness = await createApiTestHarness();
		worker = recordGuildDeletions();
		const setup = await setupTestGuildWithMembers(harness, 3);
		owner = setup.owner;
		[member, jr, mod] = setup.members as [TestAccount, TestAccount, TestAccount];
		guildId = setup.guild.id;
		for (const account of [owner, ...setup.members]) await ensureSessionStarted(harness, account.token);
		const role = async (name: string, account: TestAccount) => {
			const {id} = await createRole(harness, owner.token, guildId, {name, permissions: '0'});
			await addMemberRole(harness, owner.token, guildId, account.userId, id);
			return id;
		};
		roles = {jr: await role('Jr', jr), mod: await role('Mod', mod)};
		openId = (await createChannel(harness, owner.token, guildId, 'nyilt')).id;
		secretId = (await createChannel(harness, owner.token, guildId, 'titkos')).id;
		logId = (await createChannel(harness, owner.token, guildId, 'log')).id;
		// The private channel: the member and the owner. The log: the owner and Mod.
		await overwrite(secretId, guildId, '0', VIEW);
		await overwrite(secretId, member.userId, VIEW, '0', 1);
		await overwrite(logId, guildId, '0', VIEW);
		await overwrite(logId, roles.mod, VIEW, '0');
		await automation.setEnabled(true);
		await caseLog.setSwitchedOn(true);
		expect((await save({log_channel_id: logId})).status).toBe(200);
	});
	afterEach(async () => {
		await harness?.shutdown();
	});

	test('the case, the member and the log get the link and the quote', async () => {
		const ref = await say(openId, `**vedd** meg <@${jr.userId}>`);
		const quote = {text: '**vedd** meg @\u2026', files: []};
		expect((await preview(jr, ref)).json.message).toEqual({quote});
		expect((await warn(ref)).json.case).toMatchObject({...ref, quote, quote_hidden: false});
		expect(await newest(mod)).toMatchObject({...ref, quote, quote_hidden: false});
		const entry = await logged();
		for (const text of [entry, dms[0]!]) {
			expect(text).toContain(`/channels/${guildId}/${openId}/${ref.message_id}`);
			expect(text).toContain('Quote: \\*\\*vedd\\*\\* meg \\@\u2026');
			expect(text).not.toContain(jr.userId);
		}
	});

	test('a moderator who cannot see the private channel gets no quote, anywhere', async () => {
		const ref = await say(secretId, 'nagyon titkos');
		await warn(ref);
		expect(await newest()).toMatchObject({quote: {text: 'nagyon titkos'}, quote_hidden: false});
		const lists = await call<SoverixCasePage>(mod, 'get', `${base()}?user_id=${member.userId}`);
		expect(lists.json.cases[0]).toMatchObject({message_id: null, quote: null, quote_hidden: true, text: 'Spam'});
		expect(JSON.stringify(lists.json)).not.toContain('nagyon titkos');
		// Neither from the message itself.
		expect((await preview(mod, ref)).status).toBe(403);
		expect((await preview(jr, ref)).json.message).toBeNull();
		expect((await warn(ref, jr)).json.code).toBe(Codes.MESSAGE_UNAVAILABLE);
		// Mod reads the log.
		const entry = await logged();
		expect(entry).toContain('Reason: Spam');
		expect(entry).toContain(ref.message_id);
		expect(entry).not.toContain('titkos');
		expect(dms[0]).toContain('nagyon titkos');
	});

	test('the log has the quote only when all its readers see the channel', async () => {
		const quoted = async () => {
			await warn(await say(secretId, 'nagyon titkos'));
			return (await logged()).includes('nagyon titkos');
		};
		await overwrite(secretId, roles.mod, VIEW, '0');
		expect(await quoted()).toBe(true);
		// A member with access of their own to the log.
		await overwrite(logId, jr.userId, VIEW, '0', 1);
		expect(await quoted()).toBe(false);
		await overwrite(secretId, jr.userId, VIEW, '0', 1);
		expect(await quoted()).toBe(true);
		// Whoever has this role as well sees the log, but not the channel.
		await overwrite(secretId, roles.jr, '0', VIEW);
		expect(await quoted()).toBe(false);
	});

	test('where @everyone reads the log there is neither a link nor a quote', async () => {
		await overwrite(logId, guildId, VIEW, '0');
		const ref = await say(openId, 'valami');
		await warn(ref);
		const entry = await logged();
		expect(entry).not.toContain('valami');
		expect(entry).not.toContain(ref.message_id);
	});

	test('the moderator can leave the quote out, the link stays', async () => {
		const ref = await say(openId, 'valami');
		expect((await warn({...ref, quote: false})).json.case).toMatchObject({...ref, quote: null, quote_hidden: false});
		expect(await logged()).not.toContain('valami');
		expect(dms[0]).toContain(ref.message_id);
		expect(dms[0]).not.toContain('valami');
	});

	test('what the moderator saw is kept when the member deletes the message meanwhile', async () => {
		const ref = await say(openId, 'gyorsan torlom');
		await preview(owner, ref);
		await createBuilder(harness, member.token)
			.delete(`/channels/${openId}/messages/${ref.message_id}`)
			.expect(204)
			.execute();
		expect((await preview(jr, ref)).json.message).toBeNull();
		expect((await warn(ref)).json.case?.quote?.text).toBe('gyorsan torlom');
		expect((await warn(ref)).json.code).toBe(Codes.MESSAGE_UNAVAILABLE);
	});

	test('a private thread is only quoted to those who are in it, and never in the log', async () => {
		const thread = await threadsRequest<{id: string}>(harness, member.token)
			.post(`/channels/${openId}/threads`)
			.body({name: 'privat', type: ChannelTypes.PRIVATE_THREAD})
			.expect(201)
			.execute();
		const {id} = await threadsRequest<{id: string}>(harness, member.token)
			.post(`/channels/${thread.id}/messages`)
			.body({content: 'szal titka'})
			.execute();
		const ref = {channel_id: thread.id, message_id: id};
		// The owner may manage threads, so they can read it.
		expect((await warn(ref)).json.case?.quote?.text).toBe('szal titka');
		expect(await newest(mod)).toMatchObject({message_id: null, quote: null, quote_hidden: true});
		expect((await preview(jr, ref)).json.message).toBeNull();
		expect(await logged()).not.toContain('szal titka');
	});

	test('of files only their kind is kept', async () => {
		const file = (index: number, filename: string) => ({index, filename, data: loadFixture('yeah.png')});
		const {response, json: sent} = await sendMessageWithAttachments(
			harness,
			member.token,
			openId,
			{
				content: '',
				attachments: [
					{id: 0, filename: 'titkos-nev.png'},
					{id: 1, filename: 'lista.txt'},
				],
			},
			[file(0, 'titkos-nev.png'), {index: 1, filename: 'lista.txt', data: Buffer.from('adat')}],
		);
		expect(response.status).toBe(200);
		await warn({channel_id: openId, message_id: sent.id});
		expect((await newest()).quote).toEqual({text: '', files: ['image', 'file']});
		expect((await caseLog.get(guild(), 1))!.quote).not.toContain('titkos-nev');
		expect(await logged()).toContain('Quote: \\[image\\] \\[file\\]');
	});

	test('only a message of this member, from this community', async () => {
		const strange = await say(openId, 'nem az enyem', jr);
		expect((await preview(owner, strange)).json.message).toBeNull();
		expect((await warn(strange)).json.code).toBe(Codes.MESSAGE_UNAVAILABLE);
		expect((await warn({channel_id: '5', message_id: '6'})).json.code).toBe(Codes.MESSAGE_UNAVAILABLE);
	});

	test('voiding deletes the quote and keeps the case, before the log is written too', async () => {
		await warn(await say(openId, 'valami'));
		const {json} = await call<SoverixCaseVoidResponse>(owner, 'delete', `${base()}/1`);
		expect(json.case).toMatchObject({number: 1, text: 'Spam', quote: null, quote_hidden: false});
		expect((await caseLog.get(guild(), 1))!.quote).toBeNull();
		const entry = await logged(0);
		expect(entry).toContain('**Warning** · #1');
		expect(entry).not.toContain('valami');
	});

	test('editing keeps the quote, and a voided row of an older API shows none', async () => {
		await warn(await say(openId, 'valami'));
		const edited = await call<SoverixCase>(owner, 'patch', `${base()}/1`, {text: 'Masik indok'});
		expect(edited.json).toMatchObject({text: 'Masik indok', quote: {text: 'valami'}});
		const row = (await caseLog.get(guild(), 1))!;
		await caseLog.save({...row, voided_at: new Date(), voided_by: createUserID(BigInt(owner.userId))});
		expect((await newest()).quote).toBeNull();
	});

	test('the export of the member has the quote and the link', async () => {
		const ref = await say(secretId, 'nagyon titkos');
		await warn(ref);
		expect(await exportSoverixCases(createUserID(BigInt(member.userId)))).toEqual([
			expect.objectContaining({...ref, quote: {text: 'nagyon titkos', files: []}}),
		]);
	});

	test('once the channel is deleted, only those who saw every channel read the quote', async () => {
		await warn(await say(openId, 'valami'));
		await createBuilder(harness, owner.token).delete(`/channels/${openId}`).expect(204).execute();
		expect((await newest()).quote?.text).toBe('valami');
		expect(await newest(mod)).toMatchObject({quote: null, quote_hidden: true});
		expect(await logged()).not.toContain('valami');
	});

	describe('before the warning', () => {
		test('Jr. Mod gets no count from any answer, only that it brings a timeout', async () => {
			await escalate(3);
			expect((await preview(jr)).json).toEqual({reasons: [], active: null, times_out: false, message: null});
			await warn();
			const {json} = await warn(undefined, jr);
			expect(json.outcome).toMatchObject({warnings: null, warning_limit: null});
			expect((await preview(jr)).json).toEqual({reasons: [], active: null, times_out: true, message: null});
			expect(
				(await call(jr, 'get', `/guilds/${guildId}/soverix-automation/word-filter/warnings/${member.userId}`)).status,
			).toBe(403);
			expect((await preview()).json).toMatchObject({
				active: {count: 2, limit: 3, timeout_minutes: 60},
				times_out: true,
			});
		});

		test('no timeout is announced where none would follow', async () => {
			await escalate(1);
			expect((await preview()).json.times_out).toBe(true);
			const row = (await getGuildRepository().getMember(guild(), createUserID(BigInt(member.userId))))!.toRow();
			await getGuildRepository().upsertMember({...row, communication_disabled_until: new Date(Date.now() + DAY)}, row);
			expect((await preview()).json.times_out).toBe(false);
		});

		test('it needs the access to warn, and a member below', async () => {
			expect((await preview(member, undefined, jr)).status).toBe(403);
			expect((await preview(jr, undefined, owner)).json.code).toBe(Codes.TARGET_FORBIDDEN);
			await save({enabled: false});
			expect((await preview()).json.code).toBe(Codes.NOT_ENABLED);
		});
	});

	describe('ready reasons', () => {
		test('keep their order, reach those who may only warn, and older clients leave them alone', async () => {
			expect((await save({reasons: ['Spam', '  Serto   beszed ', 'Spam']})).json.reasons).toEqual([
				'Spam',
				'Serto beszed',
			]);
			expect((await save({retention_days: 180})).json.reasons).toEqual(['Spam', 'Serto beszed']);
			expect((await save({reasons: ['Serto beszed', 'Spam']})).json.reasons).toEqual(['Serto beszed', 'Spam']);
			expect((await preview(jr)).json.reasons).toEqual(['Serto beszed', 'Spam']);
		});

		test('a case keeps its text when the list changes', async () => {
			await save({reasons: ['Spam']});
			await warn();
			await save({reasons: []});
			expect((await newest()).text).toBe('Spam');
		});

		test('25 at most, 100 characters each, and only with "manage the community"', async () => {
			const many = Array.from({length: 26}, (_, index) => `Indok ${index}`);
			expect((await save({reasons: many})).status).toBe(400);
			expect((await save({reasons: many.slice(1)})).status).toBe(200);
			expect((await save({reasons: ['a'.repeat(101)]})).status).toBe(400);
			expect((await save({reasons: ['']})).status).toBe(400);
			expect((await save({reasons: []}, mod)).status).toBe(403);
		});

		test('every change is in the audit log', async () => {
			await save({reasons: ['Spam']});
			await save({reasons: ['Spam', 'Reklam']});
			const logs = await getGuildRepository().listAuditLogs({guildId: guild(), limit: 100});
			const changes = logs
				.filter(({actionType}) => actionType === AuditLogActionType.GUILD_UPDATE)
				.flatMap((log) => [...(log.changes ?? [])])
				.filter(({key}) => key === 'soverix_cases_reasons');
			expect(changes).toHaveLength(2);
			expect(changes).toContainEqual(expect.objectContaining({old_value: ['Spam'], new_value: ['Spam', 'Reklam']}));
		});
	});
});
