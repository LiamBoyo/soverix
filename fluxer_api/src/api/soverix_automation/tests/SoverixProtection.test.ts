// SPDX-License-Identifier: AGPL-3.0-or-later

import type {TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createChannelID, createGuildID, createUserID} from '@app/api/BrandedTypes';
import {createPermissionOverwrite} from '@app/api/channel/tests/ChannelTestUtils';
import {createTestChannelService} from '@app/api/channel/tests/CrosspostTestUtils';
import {threadsRequest} from '@app/api/channel/tests/ThreadTestUtils';
import {clearChannelThreadsTaintCacheForTesting} from '@app/api/experiment/ChannelThreadsGate';
import {recordGuildDeletions} from '@app/api/guild/tests/GuildDeletionTestUtils';
import {
	addMemberRole,
	createChannel,
	createChannelInvite,
	createGuild,
	createRole,
	setupTestGuildWithMembers,
} from '@app/api/guild/tests/GuildTestUtils';
import {ensureSessionStarted} from '@app/api/message/tests/MessageTestUtils';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {getChannelRepository, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {onSoverixAutomationGuildDeleted} from '@app/api/soverix_automation/SoverixAutomationHooks';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {
	type SoverixProtectionLogPayload,
	sendSoverixProtectionLog,
} from '@app/api/soverix_automation/SoverixProtectionLog';
import {soverixProtectionRepository as protections} from '@app/api/soverix_automation/SoverixProtectionRepository';
import {setSoverixProtectionSwitch} from '@app/api/soverix_automation/SoverixProtectionService';
import {setSoverixWordFilterSwitch} from '@app/api/soverix_automation/SoverixWordFilterService';
import {SOVERIX_SENDERS, useSoverixSender} from '@app/api/soverix_automation/tests/SoverixSenderTestUtils';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import type {RecordingWorkerService} from '@app/api/test/RecordingWorkerService';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {ChannelTypes, Permissions} from '@fluxer/constants/src/ChannelConstants';
import {SoverixProtectionErrorCodes as Codes} from '@fluxer/constants/src/SoverixProtectionConstants';
import {
	type SoverixWordFilterAction,
	SoverixWordFilterErrorCodes as WordCodes,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {
	SoverixProtectionResponse,
	SoverixProtectionTestResponse,
	SoverixProtectionUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixProtectionSchemas';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

type RuleName = 'flood' | 'repeat' | 'mentions' | 'invites' | 'pages';
type ListName = 'blocked' | 'allowed' | 'partners';
type Patch = Partial<Omit<SoverixProtectionUpdateBody, RuleName | ListName>> & {
	[Rule in RuleName]?: Partial<SoverixProtectionUpdateBody[Rule]>;
} & {[List in ListName]?: Partial<SoverixProtectionUpdateBody[List]>};

interface SendResult {
	id: string;
	code?: string;
	rule?: string;
	warnings?: number | null;
	warning_limit?: number | null;
	timeout_minutes?: number | null;
}

const ESCALATION = {enabled: true, warnings: 2, hours: 24, timeout_minutes: 60};
const TEXT = 'gyere a szerveremre most';

describe.each(SOVERIX_SENDERS)('Soverix message protection, sent by %s', (sender) => {
	let harness: ApiTestHarness;
	let worker: RecordingWorkerService;
	let owner: TestAccount;
	let member: TestAccount;
	let other: TestAccount;
	let guildId: string;
	let channelId: string;
	let secondId: string;
	let sentCount = 0;

	const guild = () => createGuildID(BigInt(guildId));
	const base = () => `/guilds/${guildId}/soverix-automation`;
	/** Every rule is off, except for the ones in the patch. */
	const body = ({flood, repeat, mentions, invites, pages, blocked, allowed, partners, ...rest}: Patch) => {
		const rule = {enabled: false, action: 'block' as SoverixWordFilterAction};
		const list = {add: [], remove: []};
		const on = <T extends object>(patch: T | undefined) => ({...(patch && {enabled: true}), ...patch});
		return {
			enabled: true,
			log_channel_id: null,
			timeout_minutes: 60,
			exempt_moderators: false,
			exempt_role_ids: [],
			exempt_channel_ids: [],
			...rest,
			flood: {...rule, messages: 7, seconds: 5, ...on(flood)},
			repeat: {...rule, count: 3, seconds: 60, min_length: 10, ...on(repeat)},
			mentions: {...rule, max: 6, ...on(mentions)},
			invites: {...rule, ...on(invites)},
			pages: {...rule, mode: 'blocklist' as const, ...on(pages)},
			blocked: {...list, ...blocked},
			allowed: {...list, ...allowed},
			partners: {...list, ...partners},
		};
	};
	const trySave = (patch: Patch, token = owner.token) =>
		createBuilder<SoverixProtectionResponse & {code?: string}>(harness, token)
			.put(`${base()}/protection`)
			.body(body(patch))
			.executeRaw();
	const save = async (patch: Patch) => {
		const {response, json} = await trySave(patch);
		expect([response.status, json.code]).toEqual([200, undefined]);
		return json;
	};
	const saveWords = (words: Array<string>, escalation = ESCALATION, action: SoverixWordFilterAction = 'warn') =>
		createBuilder(harness, owner.token)
			.put(`${base()}/word-filter`)
			.body({
				enabled: words.length > 0,
				log_channel_id: null,
				action,
				escalation,
				accents: true,
				exempt_moderators: false,
				exempt_role_ids: [],
				exempt_channel_ids: [],
				entries: {add: words.map((text) => ({text, mode: 'word', action: null})), change: [], remove: []},
				allowed: {add: [], remove: []},
			})
			.expect(200)
			.execute();
	const send = async (
		content: string,
		{
			account = member,
			channel = channelId,
			...extra
		}: {account?: TestAccount; channel?: string; nonce?: string} & Record<string, unknown> = {},
	) => {
		const {response, json} = await threadsRequest<SendResult>(harness, account.token)
			.post(`/channels/${channel}/messages`)
			.body({content, ...extra})
			.executeRaw();
		return {...json, status: response.status};
	};
	/** Different texts, so that only the flood rule can stop them. */
	const flood = async (count: number, options: Parameters<typeof send>[1] = {}) => {
		const results: Array<Awaited<ReturnType<typeof send>>> = [];
		for (let index = 0; index < count; index++) results.push(await send(`ez a ${++sentCount}. levelem`, options));
		return results;
	};
	const statuses = (results: Array<{status: number}>) => results.map(({status}) => status);
	const isTimedOut = async (account = member) =>
		Boolean(
			(await getGuildRepository().getMember(guild(), createUserID(BigInt(account.userId))))?.communicationDisabledUntil,
		);
	const warningsOf = async (account = member) =>
		(
			await createBuilder<{count: number}>(harness, owner.token)
				.get(`${base()}/word-filter/warnings/${account.userId}`)
				.execute()
		).count;
	const logJobs = () =>
		worker.byTask('soverixProtectionLog').map((job) => job.payload as never as SoverixProtectionLogPayload);
	const waitForLogs = async (count: number) => {
		await vi.waitFor(() => expect(logJobs()).toHaveLength(count));
		return logJobs();
	};
	const createLog = async () => {
		const {id} = await createChannel(harness, owner.token, guildId, 'log');
		await createPermissionOverwrite(harness, owner.token, id, guildId, {
			type: 0,
			allow: '0',
			deny: Permissions.VIEW_CHANNEL.toString(),
		});
		return id;
	};
	const write = async (payload: SoverixProtectionLogPayload, logId: string) => {
		expect(await sendSoverixProtectionLog(createTestChannelService(), payload)).toBe(true);
		const rows = await getChannelRepository().messages.listMessages(createChannelID(BigInt(logId)), undefined, 50);
		return rows.sort((a, b) => (a.id < b.id ? 1 : -1))[0]!.content!;
	};
	const giveRole = async (account: TestAccount, permissions: bigint) => {
		const role = await createRole(harness, owner.token, guildId, {name: 'role', permissions: permissions.toString()});
		await addMemberRole(harness, owner.token, guildId, account.userId, role.id);
		return role.id;
	};

	beforeEach(async () => {
		harness = await createApiTestHarness();
		clearChannelThreadsTaintCacheForTesting();
		worker = recordGuildDeletions();
		const setup = await setupTestGuildWithMembers(harness, 2);
		owner = setup.owner;
		[member, other] = setup.members as [TestAccount, TestAccount];
		guildId = setup.guild.id;
		channelId = (await createChannel(harness, owner.token, guildId, 'chat')).id;
		secondId = (await createChannel(harness, owner.token, guildId, 'second')).id;
		for (const account of [owner, member, other]) await ensureSessionStarted(harness, account.token);
		await automation.setEnabled(true);
		await setSoverixProtectionSwitch(true);
		await setSoverixWordFilterSwitch(true);
		await useSoverixSender(harness, sender);
	});
	afterEach(async () => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		await harness?.shutdown();
	});

	test('is off by default, and needs both instance switches', async () => {
		const settings = await createBuilder<SoverixProtectionResponse>(harness, owner.token)
			.get(`${base()}/protection`)
			.execute();
		expect(settings).toMatchObject({
			enabled: false,
			flood: {enabled: true, action: 'block', messages: 7, seconds: 5},
			repeat: {enabled: true, count: 3, seconds: 60, min_length: 10},
			mentions: {enabled: true, max: 6},
			invites: {enabled: false},
			pages: {enabled: false, mode: 'blocklist'},
			warnings: [],
		});
		await save({enabled: false, repeat: {}});
		for (let count = 0; count < 4; count++) expect((await send(TEXT)).status).toBe(200);
		await save({repeat: {}});
		expect((await send(TEXT)).status).toBe(200);
		expect((await send(TEXT)).status).toBe(200);
		expect(await send(TEXT)).toMatchObject({status: 403, code: Codes.BLOCKED, rule: 'repeat'});
		await setSoverixProtectionSwitch(false);
		expect((await send(TEXT)).status).toBe(200);
		expect((await trySave({})).json.code).toBe(Codes.FEATURE_DISABLED);
	});

	describe('flood', () => {
		test('stops the seventh message of a member, in every channel together', async () => {
			await save({flood: {}});
			expect(statuses(await flood(3))).toEqual([200, 200, 200]);
			expect(statuses(await flood(3, {channel: secondId}))).toEqual([200, 200, 200]);
			// Members are counted on their own.
			expect(statuses(await flood(3, {account: other}))).toEqual([200, 200, 200]);
			const [stopped] = await flood(1);
			expect(stopped).toMatchObject({status: 403, code: Codes.BLOCKED, rule: 'flood'});
			expect(stopped).not.toHaveProperty('warnings');
		});

		test('ends when the member slows down', async () => {
			await save({flood: {messages: 3, seconds: 5}});
			vi.useFakeTimers({toFake: ['Date'], now: Date.now()});
			expect(statuses(await flood(3))).toEqual([200, 200, 403]);
			vi.setSystemTime(Date.now() + 5001);
			expect(statuses(await flood(2))).toEqual([200, 200]);
		});

		test('counts messages without text too', async () => {
			await save({flood: {messages: 3}, repeat: {}});
			const emoji = '\u{1f600}'.repeat(12);
			expect(statuses([await send(emoji), await send(emoji), await send(emoji)])).toEqual([200, 200, 403]);
		});

		test('the same message sent again is not another one', async () => {
			await save({flood: {messages: 3}});
			for (let count = 0; count < 5; count++) expect((await send('szia', {nonce: '77'})).status).toBe(200);
			expect(statuses(await flood(2))).toEqual([200, 403]);
		});
	});

	describe('one wave is one warning', () => {
		test('a wave alone never brings the timeout of the escalation', async () => {
			await saveWords([]);
			await save({flood: {action: 'warn', messages: 3}});
			const results = await flood(12);
			expect(statuses(results)).toEqual([200, 200, ...Array.from({length: 10}, () => 403)]);
			expect(results[2]).toMatchObject({rule: 'flood', warnings: 1, warning_limit: 2, timeout_minutes: null});
			// The rest is stopped without a word about warnings.
			for (const result of results.slice(3)) expect(result).not.toHaveProperty('warnings');
			expect(await warningsOf()).toBe(1);
			expect(await isTimedOut()).toBe(false);
		});

		test('also when it breaks the flood and the repeat rule, in several channels and at once', async () => {
			await saveWords([]);
			await save({flood: {action: 'warn', messages: 5}, repeat: {action: 'warn'}});
			const results = await Promise.all(
				Array.from({length: 14}, (_, index) => send(TEXT, {channel: index % 2 ? channelId : secondId})),
			);
			expect(results.filter(({status}) => status === 403).length).toBeGreaterThanOrEqual(12);
			expect(await warningsOf()).toBe(1);
			expect(await isTimedOut()).toBe(false);
		});

		test('the next wave is the next warning, and that one can bring the timeout', async () => {
			await saveWords([]);
			await save({repeat: {action: 'warn'}});
			vi.useFakeTimers({toFake: ['Date'], now: Date.now()});
			const wave = async () => {
				const results = [];
				for (let count = 0; count < 5; count++) results.push(await send(TEXT));
				return results;
			};
			expect((await wave())[2]).toMatchObject({warnings: 1});
			vi.setSystemTime(Date.now() + 61_000);
			const second = await wave();
			expect(statuses(second).slice(0, 2)).toEqual([200, 200]);
			expect(second[2]).toMatchObject({rule: 'repeat', warnings: 2, timeout_minutes: 60});
			expect(await isTimedOut()).toBe(true);
		});

		test('shares its warnings with the word filter', async () => {
			await saveWords(['szar']);
			await save({repeat: {action: 'warn'}});
			expect(await send('szar')).toMatchObject({code: WordCodes.BLOCKED, warnings: 1});
			await send(TEXT);
			await send(TEXT);
			expect(await send(TEXT)).toMatchObject({code: Codes.BLOCKED, warnings: 2, timeout_minutes: 60});
			expect(await isTimedOut()).toBe(true);
			const audit = (await getGuildRepository().listAuditLogs({guildId: guild(), limit: 50})).find(
				(entry) => entry.actionType === AuditLogActionType.MEMBER_UPDATE && entry.reason,
			);
			expect(audit?.reason).toBe('Soverix message protection');
		});

		test('the log has one entry with the number of messages', async () => {
			const logId = await createLog();
			await saveWords([]);
			await save({log_channel_id: logId, repeat: {action: 'warn'}});
			for (let count = 0; count < 10; count++) await send(TEXT, {channel: count % 2 ? channelId : secondId});
			const [job, ...rest] = await waitForLogs(1);
			expect(rest).toEqual([]);
			expect(JSON.stringify(job)).not.toContain('szerveremre');
			const [{options}] = worker.byTask('soverixProtectionLog') as never as [{options?: {runAt?: Date}}];
			expect(options!.runAt!.getTime()).toBeGreaterThan(Date.now() + 55_000);
			const content = await write(job!, logId);
			expect(content).toContain('8 messages blocked');
			expect(content).toContain('repeated message');
			expect(content).toContain('Warning: 1/2');
			expect(content).toContain(`<#${channelId}>`);
			expect(content).toContain(`<#${secondId}>`);
			expect(content).not.toContain('szerveremre');
		});

		test('only logging lets everything through, in one entry', async () => {
			const logId = await createLog();
			await save({log_channel_id: logId, repeat: {action: 'log'}});
			for (let count = 0; count < 6; count++) expect((await send(TEXT)).status).toBe(200);
			const [job] = await waitForLogs(1);
			expect(await write(job!, logId)).toContain('4 messages, only logged');
		});
	});

	describe('repeat', () => {
		test('compares the text, whatever its case and spaces are', async () => {
			await save({repeat: {}});
			expect((await send('Gyere a szerveremre')).status).toBe(200);
			expect((await send('gyere  a   szerveremre', {channel: secondId})).status).toBe(200);
			expect((await send('valami egészen más szöveg')).status).toBe(200);
			expect(await send('GYERE A SZERVEREMRE')).toMatchObject({status: 403, rule: 'repeat'});
		});

		test('leaves short texts and emojis alone', async () => {
			await save({repeat: {}});
			const emoji = '\u{1f600}'.repeat(12);
			for (const text of ['ok', 'köszönöm', emoji]) {
				for (let count = 0; count < 4; count++) expect((await send(text)).status).toBe(200);
			}
			await save({repeat: {min_length: 2}});
			await send('na jó');
			await send('na jó');
			expect((await send('na jó')).status).toBe(403);
		});
	});

	test('stops more mentions than allowed, each member and role once', async () => {
		await save({mentions: {max: 2}});
		const ids = [owner, member, other].map(({userId}) => `<@${userId}>`);
		const role = await giveRole(other, 0n);
		expect((await send(`${ids[0]} ${ids[1]} ${ids[0]} ${ids[1]}`)).status).toBe(200);
		expect(await send(ids.join(' '))).toMatchObject({status: 403, rule: 'mentions'});
		expect(await send(`${ids[0]} ${ids[1]} <@&${role}>`)).toMatchObject({status: 403, rule: 'mentions'});
	});

	describe('links', () => {
		test('a forbidden site is stopped, one that only ends like it is not', async () => {
			await save({pages: {}, blocked: {add: ['pelda.hu']}});
			expect(await send('nézd https://sub.pelda.hu/x')).toMatchObject({status: 403, rule: 'pages'});
			expect((await send('nézd https://rosszpelda.hu/x')).status).toBe(200);
		});

		test('an edit cannot add one, but an older one does not get in the way', async () => {
			const old = await send('régi https://pelda.hu/regi');
			const clean = await send('szia');
			await save({pages: {}, blocked: {add: ['pelda.hu']}});
			const edit = async (id: string, content: string) => {
				const {response, json} = await createBuilder<{code?: string}>(harness, member.token)
					.patch(`/channels/${channelId}/messages/${id}`)
					.body({content})
					.executeRaw();
				return [response.status, json.code];
			};
			expect(await edit(clean.id, 'szia https://pelda.hu')).toEqual([403, Codes.BLOCKED]);
			expect(await edit(old.id, 'régi, javítva: https://pelda.hu/regi')).toEqual([200, undefined]);
			expect(await edit(old.id, 'https://pelda.hu/regi https://pelda.hu/uj')).toEqual([403, Codes.BLOCKED]);
		});

		test('stops a forwarded link', async () => {
			const source = await send('nézd https://pelda.hu');
			await save({pages: {}, blocked: {add: ['pelda.hu']}});
			const {response, json} = await createBuilder<SendResult>(harness, member.token)
				.post(`/channels/${secondId}/messages`)
				.body({message_reference: {type: 1, message_id: source.id, channel_id: channelId, guild_id: guildId}})
				.executeRaw();
			expect([response.status, json.rule]).toEqual([403, 'pages']);
		});

		test('checks forum posts', async () => {
			await save({pages: {}, blocked: {add: ['pelda.hu']}});
			const forum = await threadsRequest<{id: string}>(harness, owner.token)
				.post(`/guilds/${guildId}/channels`)
				.body({name: 'forum', type: ChannelTypes.GUILD_FORUM})
				.execute();
			const {response, json} = await threadsRequest<SendResult>(harness, member.token)
				.post(`/channels/${forum.id}/threads`)
				.body({name: 'cim', message: {content: 'https://pelda.hu'}})
				.executeRaw();
			expect([response.status, json.rule]).toEqual([403, 'pages']);
		});

		test('knows the own community and its partners by any of their invites', async () => {
			const partner = await createGuild(harness, other.token, 'Partner');
			const stranger = await createGuild(harness, other.token, 'Idegen');
			const invite = async (account: TestAccount, channel: string) =>
				`https://soverix.gg/${(await createChannelInvite(harness, account.token, channel)).code}`;
			const [own, first, foreign] = [
				await invite(owner, channelId),
				await invite(other, partner.system_channel_id!),
				await invite(other, stranger.system_channel_id!),
			];
			const saved = await save({invites: {}, partners: {add: [first, 'discord.gg/Baratok']}});
			expect(saved.partners.map(({label}) => label)).toEqual(['Partner', 'discord.gg/Baratok']);
			const another = (await createChannel(harness, other.token, partner.id, 'masik')).id;
			for (const link of [own, first, await invite(other, another), 'https://discord.gg/Baratok']) {
				expect([link, (await send(`gyertek ${link}`)).status]).toEqual([link, 200]);
			}
			for (const link of [foreign, 'https://discord.gg/masok', 'soverix.gg/nincsilyen', 'https://fluxer.gg/abcd']) {
				expect(await send(`gyertek ${link}`)).toMatchObject({status: 403, rule: 'invites'});
			}
			// Soverix is always allowed as a site. The invite rule still holds.
			await save({invites: {}, pages: {mode: 'allowlist'}});
			expect((await send('https://soverix.gg')).status).toBe(200);
			expect((await send(first)).status).toBe(200);
			expect((await send(foreign)).status).toBe(403);
			for (const link of [own, 'https://pelda.hu', 'https://soverix.gg/nincsilyen']) {
				const {response, json} = await trySave({partners: {add: [link]}});
				expect([response.status, json.code]).toEqual([400, Codes.PARTNER_INVALID]);
			}
		});

		test('every message with one is a warning, but one message is only punished once', async () => {
			await saveWords(['szar'], {...ESCALATION, warnings: 5});
			await save({pages: {action: 'warn'}, blocked: {add: ['pelda.hu']}, repeat: {count: 2, action: 'warn'}});
			expect(await send('szar https://pelda.hu valami')).toMatchObject({rule: 'pages', warnings: 1});
			expect(await warningsOf()).toBe(1);
			expect(await send('szar https://pelda.hu valami')).toMatchObject({rule: 'pages', warnings: 2});
			await send('https://pelda.hu', {nonce: '5'});
			expect(await send('https://pelda.hu', {nonce: '5'})).not.toHaveProperty('warnings');
			expect(await warningsOf()).toBe(3);
		});

		test('a link that is only logged does not hide a forbidden word', async () => {
			const logId = await createLog();
			await saveWords(['szar'], ESCALATION, 'block');
			await save({log_channel_id: logId, pages: {action: 'log'}, blocked: {add: ['pelda.hu']}});
			expect((await send('szar https://pelda.hu')).code).toBe(WordCodes.BLOCKED);
			expect((await send('jó https://pelda.hu/titok')).status).toBe(200);
			const jobs = await waitForLogs(2);
			const content = await write(jobs[1]!, logId);
			expect(content).toContain('Link: `pelda.hu`');
			expect(content).not.toContain('titok');
			// The log does not advertise it where everyone can read.
			await createPermissionOverwrite(harness, owner.token, logId, guildId, {
				type: 0,
				allow: Permissions.VIEW_CHANNEL.toString(),
				deny: '0',
			});
			expect(await write(jobs[1]!, logId)).not.toContain('pelda.hu');
		});

		test('the test tells what would happen with the unsaved settings', async () => {
			const check = async (text: string, patch: Patch) =>
				await createBuilder<SoverixProtectionTestResponse>(harness, owner.token)
					.post(`${base()}/protection/test`)
					.body({text, settings: body(patch)})
					.expect(200)
					.execute();
			const patch: Patch = {
				invites: {action: 'warn'},
				pages: {mode: 'allowlist'},
				allowed: {add: ['pelda.hu']},
			};
			const result = await check('https://a.pelda.hu https://masik.hu discord.gg/abcd https://klipy.com/x', patch);
			expect(result.action).toBe('warn');
			expect(result.links.map(({text, stopped, reason}) => [text, stopped, reason])).toEqual([
				['a.pelda.hu', false, 'listed'],
				['masik.hu', true, 'not_listed'],
				['discord.gg/abcd', true, 'foreign'],
				['klipy.com', false, 'always'],
			]);
			expect(await check('https://p\u0435lda.hu', {pages: {}, blocked: {add: ['pelda.hu']}})).toMatchObject({
				action: 'block',
				links: [{reason: 'lookalike', stopped: true}],
			});
			expect(await check('semmi', patch)).toEqual({action: null, links: []});
			expect((await send('https://masik.hu')).status).toBe(200);
		});
	});

	test('leaves the exempt roles, channels and moderators alone', async () => {
		const patch: Patch = {pages: {}, blocked: {add: ['pelda.hu']}};
		const role = await giveRole(member, 0n);
		const link = 'https://pelda.hu';
		await save(patch);
		expect((await send(link)).status).toBe(403);
		await save({...patch, exempt_role_ids: [role]});
		expect((await send(link)).status).toBe(200);
		await save({...patch, exempt_channel_ids: [secondId]});
		expect((await send(link)).status).toBe(403);
		expect((await send(link, {channel: secondId})).status).toBe(200);
		await save({...patch, exempt_moderators: true});
		expect((await send(link, {account: owner})).status).toBe(200);
		expect((await send(link)).status).toBe(403);
	});

	test('lets messages through when the counters do not work', async () => {
		await save({flood: {messages: 3}, repeat: {count: 2}});
		vi.spyOn(getKVClient(), 'zadd').mockRejectedValue(new Error('no Valkey'));
		for (let count = 0; count < 5; count++) expect((await send(TEXT)).status).toBe(200);
	});

	test('still stops the message when only the warning fails', async () => {
		await save({pages: {action: 'warn'}, blocked: {add: ['pelda.hu']}});
		vi.spyOn(getKVClient(), 'zadd').mockRejectedValue(new Error('no Valkey'));
		expect(await send('https://pelda.hu')).toMatchObject({status: 403, rule: 'pages'});
	});

	test('every counter ends on its own', async () => {
		const logId = await createLog();
		await save({log_channel_id: logId, flood: {messages: 3, action: 'warn'}, repeat: {count: 2}, mentions: {max: 1}});
		for (let count = 0; count < 5; count++) await send(TEXT);
		await send(`<@${owner.userId}> <@${member.userId}>`);
		await vi.waitFor(() => expect(logJobs().length).toBeGreaterThanOrEqual(1));
		await new Promise((resolve) => setTimeout(resolve, 50));
		const keys = await getKVClient().scan('svx:mp:*', 1000);
		expect(keys.length).toBeGreaterThanOrEqual(5);
		for (const key of keys) expect([key, (await getKVClient().ttl(key)) > 0]).toEqual([key, true]);
	});

	test('timeouts need the permission to time out members', async () => {
		await giveRole(other, Permissions.MANAGE_GUILD);
		const attempt = async (patch: Patch) => (await trySave(patch, other.token)).json.code;
		expect(await attempt({flood: {action: 'timeout'}})).toBe(WordCodes.TIMEOUT_FORBIDDEN);
		expect(await attempt({flood: {action: 'warn'}, pages: {}, blocked: {add: ['pelda.hu']}})).toBeUndefined();
		await saveWords([]);
		expect(await attempt({flood: {action: 'warn'}, repeat: {action: 'warn'}})).toBe(WordCodes.TIMEOUT_FORBIDDEN);
		await save({flood: {action: 'timeout'}, pages: {action: 'timeout'}, invites: {}});
		expect(await attempt({flood: {action: 'timeout', messages: 3}, pages: {action: 'timeout'}})).toBe(
			WordCodes.TIMEOUT_FORBIDDEN,
		);
		expect(await attempt({flood: {action: 'timeout'}, pages: {action: 'timeout'}, blocked: {add: ['a.hu']}})).toBe(
			WordCodes.TIMEOUT_FORBIDDEN,
		);
		// Less is always possible.
		expect(await attempt({pages: {action: 'timeout'}, allowed: {add: ['a.hu']}})).toBeUndefined();
		expect(await attempt({})).toBeUndefined();
		expect((await trySave({}, member.token)).response.status).toBe(403);
	});

	test('a timeout rule times the member out at once', async () => {
		await save({timeout_minutes: 5, flood: {action: 'timeout', messages: 3}});
		expect((await flood(3))[2]).toMatchObject({rule: 'flood', warnings: null, timeout_minutes: 5});
		expect(await isTimedOut()).toBe(true);
	});

	test('checks what is saved, and writes it to the audit log', async () => {
		const code = async (patch: Patch) => (await trySave(patch)).json.code;
		expect(await code({blocked: {add: ['co.uk']}})).toBe(Codes.DOMAIN_INVALID);
		expect(await code({flood: {action: 'log'}})).toBe(WordCodes.LOG_CHANNEL_NEEDED);
		expect(await code({exempt_role_ids: [guildId]})).toBe(WordCodes.EXEMPTION_INVALID);
		expect((await trySave({flood: {messages: 1}})).response.status).toBe(400);
		const saved = await save({pages: {}, blocked: {add: ['https://www.pelda.hu/x', 'PELDA.hu', 'példa.hu']}});
		expect(saved.blocked.map(({domain, label}) => [domain, label])).toEqual([
			['pelda.hu', 'pelda.hu'],
			['xn--plda-bpa.hu', 'példa.hu'],
		]);
		const next = await save({pages: {}, blocked: {remove: [saved.blocked[0]!.id]}});
		expect(next.blocked).toHaveLength(1);
		const changes = (await getGuildRepository().listAuditLogs({guildId: guild(), limit: 50}))
			.filter((entry) => entry.actionType === AuditLogActionType.GUILD_UPDATE)
			.flatMap((entry) => entry.changes ?? []);
		expect(changes).toContainEqual(
			expect.objectContaining({key: 'soverix_protection_blocked', new_value: '+ pelda.hu, + xn--plda-bpa.hu'}),
		);
		expect(changes).toContainEqual(
			expect.objectContaining({key: 'soverix_protection_blocked', new_value: '- pelda.hu'}),
		);
		expect(changes).toContainEqual(
			expect.objectContaining({key: 'soverix_protection_pages', new_value: 'on block blocklist'}),
		);
	});

	test('the warnings can be seen while the word filter is off, and go with the community', async () => {
		await save({flood: {action: 'warn', messages: 3}});
		await flood(3);
		await setSoverixWordFilterSwitch(false);
		expect(await warningsOf()).toBe(1);
		await onSoverixAutomationGuildDeleted(guild());
		expect(await protections.get(guild())).toBeNull();
	});
});
