// SPDX-License-Identifier: AGPL-3.0-or-later

import type {TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createChannelID, createGuildID, createUserID} from '@app/api/BrandedTypes';
import {createPermissionOverwrite} from '@app/api/channel/tests/ChannelTestUtils';
import {recordGuildDeletions} from '@app/api/guild/tests/GuildDeletionTestUtils';
import {
	addMemberRole,
	createChannel,
	createGuild,
	createRole,
	leaveGuild,
	setupTestGuildWithMembers,
	updateRolePositions,
} from '@app/api/guild/tests/GuildTestUtils';
import {ensureSessionStarted} from '@app/api/message/tests/MessageTestUtils';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {onSoverixAutomationGuildDeleted} from '@app/api/soverix_automation/SoverixAutomationHooks';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import type {SoverixCaseNoticePayload} from '@app/api/soverix_automation/SoverixCaseNotice';
import {soverixCaseRepository as caseLog, type SoverixCaseRow} from '@app/api/soverix_automation/SoverixCaseRepository';
import {deleteSoverixCaseData, purgeSoverixCases} from '@app/api/soverix_automation/SoverixCaseRetention';
import {setSoverixProtectionSwitch} from '@app/api/soverix_automation/SoverixProtectionService';
import {soverixWordFilterRepository as wordFilters} from '@app/api/soverix_automation/SoverixWordFilterRepository';
import {applySoverixWordFilterSanction} from '@app/api/soverix_automation/SoverixWordFilterSanctions';
import {getSoverixWordFilter, setSoverixWordFilterSwitch} from '@app/api/soverix_automation/SoverixWordFilterService';
import {collectSoverixUserData} from '@app/api/soverix_levels/SoverixUserDataExport';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import type {RecordingWorkerService} from '@app/api/test/RecordingWorkerService';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {SoverixCaseErrorCodes as Codes} from '@fluxer/constants/src/SoverixCaseConstants';
import {DELETED_USER_ID} from '@fluxer/constants/src/UserConstants';
import type {
	SoverixCase,
	SoverixCaseAccessResponse,
	SoverixCasePage,
	SoverixCaseSettingsBody,
	SoverixCaseSettingsResponse,
	SoverixCaseSummary,
	SoverixCaseVoidResponse,
	SoverixCaseWarnResponse,
} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
import type {SoverixWordFilterMemberWarnings} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

const DAY = 86_400_000;
const ESCALATION = {enabled: true, warnings: 3, hours: 24, timeout_minutes: 60};
type Failure = {code?: string};

describe('Soverix case log', () => {
	let harness: ApiTestHarness;
	let worker: RecordingWorkerService;
	let owner: TestAccount;
	/** Below everyone. */
	let member: TestAccount;
	let jr: TestAccount;
	let mod: TestAccount;
	let sr: TestAccount;
	let guildId: string;
	let roles: Record<'jr' | 'mod' | 'sr', string>;

	const guild = () => createGuildID(BigInt(guildId));
	const idOf = (account: TestAccount) => createUserID(BigInt(account.userId));
	const base = (id = guildId) => `/guilds/${id}/soverix-automation/cases`;
	const call = async <T>(
		account: TestAccount,
		method: 'get' | 'put' | 'post' | 'patch' | 'delete',
		path: string,
		body?: object,
	) => {
		const builder = createBuilder<T & Failure>(harness, account.token)[method](path);
		const {response, json} = await (body ? builder.body(body) : builder).executeRaw();
		return {status: response.status, json};
	};
	const settings = (
		patch: Partial<SoverixCaseSettingsBody> = {},
		access: Partial<SoverixCaseSettingsBody['access']> = {},
	) => ({
		enabled: true,
		retention_days: 365,
		...patch,
		access: {warn: [], view: [], manage: [], ...access},
	});
	const save = (body: object, account = owner) =>
		call<SoverixCaseSettingsResponse>(account, 'put', `${base()}/settings`, body);
	const saveLadder = () => save(settings({}, {warn: [roles.jr, roles.mod], view: [roles.mod], manage: [roles.sr]}));
	const accessOf = async (account: TestAccount) =>
		(await call<SoverixCaseAccessResponse>(account, 'get', `${base()}/access`)).json;
	const warn = (account = owner, target = member, body: object = {reason: 'Spam a chatben'}) =>
		call<SoverixCaseWarnResponse>(account, 'post', `${base()}/members/${target.userId}/warnings`, body);
	const note = (account = owner, target = member, text = 'Beszéltem vele') =>
		call<SoverixCase>(account, 'post', `${base()}/members/${target.userId}/notes`, {text});
	const list = async (query = '', account = owner) =>
		(await call<SoverixCasePage>(account, 'get', `${base()}${query}`)).json;
	const kinds = async (query = '') => (await list(query)).cases.map(({kind}) => kind);
	const edit = (number: number, text: string, account = owner) =>
		call<SoverixCase>(account, 'patch', `${base()}/${number}`, {text});
	const voidCase = (number: number, account = owner) =>
		call<SoverixCaseVoidResponse>(account, 'delete', `${base()}/${number}`);
	const warningsPath = (target = member) =>
		`/guilds/${guildId}/soverix-automation/word-filter/warnings${target ? `/${target.userId}` : ''}`;
	const activeWarnings = async (target = member) =>
		(await call<SoverixWordFilterMemberWarnings>(owner, 'get', warningsPath(target))).json.count;
	const automatic = (action: 'warn' | 'timeout', reason?: 'Soverix message protection') =>
		applySoverixWordFilterSanction(guild(), idOf(member), {action, timeoutMinutes: 10}, ESCALATION, reason, {
			rule: 's**r',
			channelId: createChannelID(5n),
		});
	const timeOut = (until: Date | null, account = owner, target = member) =>
		call(account, 'patch', `/guilds/${guildId}/members/${target.userId}`, {
			communication_disabled_until: until?.toISOString() ?? null,
		});
	const audits = async (action: AuditLogActionType) =>
		(await getGuildRepository().listAuditLogs({guildId: guild(), limit: 100})).filter(
			(log) => log.actionType === action,
		);
	const age = async (number: number, days: number) => {
		const row = (await caseLog.get(guild(), number))!;
		await caseLog.save({...row, created_at: new Date(Date.now() - days * DAY)});
	};

	beforeEach(async () => {
		harness = await createApiTestHarness();
		worker = recordGuildDeletions();
		const setup = await setupTestGuildWithMembers(harness, 4);
		owner = setup.owner;
		[member, jr, mod, sr] = setup.members as [TestAccount, TestAccount, TestAccount, TestAccount];
		guildId = setup.guild.id;
		for (const account of [owner, ...setup.members]) await ensureSessionStarted(harness, account.token);
		// Only the roles count here: none of them can time out members.
		const role = async (name: string, account: TestAccount, permissions = 0n) => {
			const {id} = await createRole(harness, owner.token, guildId, {name, permissions: permissions.toString()});
			await addMemberRole(harness, owner.token, guildId, account.userId, id);
			return id;
		};
		roles = {
			jr: await role('Jr. Mod', jr, Permissions.VIEW_AUDIT_LOG),
			mod: await role('Mod', mod),
			sr: await role('Sr. Mod', sr, Permissions.MANAGE_GUILD),
		};
		await updateRolePositions(harness, owner.token, guildId, [
			{id: roles.jr, position: 1},
			{id: roles.mod, position: 2},
			{id: roles.sr, position: 3},
		]);
		await automation.setEnabled(true);
		await caseLog.setSwitchedOn(true);
		expect((await save(settings())).status).toBe(200);
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		await harness?.shutdown();
	});

	describe('what becomes a case', () => {
		test('timeouts, kicks and bans by hand, with who, why and until when', async () => {
			await timeOut(new Date(Date.now() + 3_600_000));
			await timeOut(null);
			await createBuilder(harness, owner.token)
				.put(`/guilds/${guildId}/bans/${member.userId}`)
				.body({reason: 'raid'})
				.expect(204)
				.execute();
			await createBuilder(harness, owner.token)
				.delete(`/guilds/${guildId}/bans/${member.userId}`)
				.expect(204)
				.execute();
			await createBuilder(harness, owner.token).delete(`/guilds/${guildId}/members/${jr.userId}`).expect(204).execute();
			const {cases, next} = await list();
			expect(next).toBeNull();
			expect(cases.map(({number, kind, member: target}) => [number, kind, target.user_id])).toEqual([
				[5, 'kick', jr.userId],
				[4, 'unban', member.userId],
				[3, 'ban', member.userId],
				[2, 'timeout_end', member.userId],
				[1, 'timeout', member.userId],
			]);
			for (const entry of cases) expect(entry).toMatchObject({source: 'moderator', actor: {user_id: owner.userId}});
			expect(cases[2]!.text).toBe('raid');
			expect(Date.parse(cases[4]!.until!)).toBeGreaterThan(Date.now());
			expect(JSON.stringify(cases)).not.toContain('@');
			// Only what is worth it can be voided.
			expect(cases.map(({voidable}) => voidable)).toEqual([true, false, true, false, true]);
		});

		test('other member changes are no cases', async () => {
			await createBuilder(harness, owner.token)
				.patch(`/guilds/${guildId}/members/${member.userId}`)
				.body({nick: 'uj'})
				.execute();
			expect(await kinds()).toEqual([]);
		});

		test('the filters write their own, once, and with the rule', async () => {
			await automatic('warn');
			await automatic('timeout', 'Soverix message protection');
			const {cases} = await list();
			expect(cases).toMatchObject([
				{kind: 'timeout', source: 'protection', actor: null, rule: 's**r', channel_id: '5', amount: 10},
				{kind: 'warning', source: 'word_filter', actor: null, rule: 's**r', counts: true},
			]);
			expect(cases).toHaveLength(2);
		});

		test('several warnings are cases of their own, and so is the timeout they bring', async () => {
			for (let index = 0; index < 3; index++) await automatic('warn');
			const {cases} = await list();
			expect(cases.map(({kind, rule}) => [kind, rule])).toEqual([
				['timeout', 'escalation'],
				['warning', 's**r'],
				['warning', 's**r'],
				['warning', 's**r'],
			]);
		});

		test('nothing is written while a switch is off, what is there stays readable', async () => {
			await automatic('warn');
			await save(settings({enabled: false}));
			await automatic('warn');
			await timeOut(new Date(Date.now() + 3_600_000));
			expect(await kinds()).toEqual(['warning']);
			expect((await warn()).json.code).toBe(Codes.NOT_ENABLED);
			expect((await note()).json.code).toBe(Codes.NOT_ENABLED);
			await caseLog.setSwitchedOn(false);
			expect(await call(owner, 'get', base())).toMatchObject({status: 403, json: {code: Codes.FEATURE_DISABLED}});
		});

		test('the moderation goes on when a case cannot be written', async () => {
			const broken = vi.spyOn(caseLog, 'create').mockRejectedValue(new Error('broken'));
			const until = new Date(Date.now() + 3_600_000);
			expect((await timeOut(until)).status).toBe(200);
			expect((await getGuildRepository().getMember(guild(), idOf(member)))?.communicationDisabledUntil).toEqual(until);
			await createBuilder(harness, owner.token)
				.put(`/guilds/${guildId}/bans/${jr.userId}`)
				.body({})
				.expect(204)
				.execute();
			expect((await automatic('warn'))?.warnings).toBe(1);
			const {status, json} = await warn();
			expect([status, json.case, json.outcome?.warnings, json.notified]).toEqual([200, null, 2, true]);
			expect(broken).toHaveBeenCalledTimes(4);
			broken.mockRestore();
			expect(await kinds()).toEqual([]);
		});

		test('a lost counter never overwrites a case', async () => {
			await note(owner, member, 'elso');
			await getKVClient().set(`svx:case:number:${guildId}`, '0');
			await note(owner, member, 'masodik');
			await getKVClient().del(`svx:case:number:${guildId}`);
			await note(owner, member, 'harmadik');
			expect((await list()).cases.map(({number, text}) => [number, text])).toEqual([
				[3, 'harmadik'],
				[2, 'masodik'],
				[1, 'elso'],
			]);
		});
	});

	describe('warnings by hand', () => {
		test('count together with those of the filters, and tell the member why', async () => {
			const filter = await getSoverixWordFilter(guild());
			await wordFilters.save(guild(), idOf(owner), {...filter, escalation: ESCALATION});
			await automatic('warn');
			await automatic('warn');
			const {json} = await warn(owner, member, {reason: 'Szidás: <@1> **x**'});
			expect(json.outcome).toMatchObject({warnings: 3, warning_limit: 3, timeout: 'applied', timeout_minutes: 60});
			expect(json).toMatchObject({
				notified: true,
				case: {number: 3, kind: 'warning', source: 'moderator', counts: true},
			});
			expect(await activeWarnings()).toBe(0);
			expect((await list()).cases[0]).toMatchObject({kind: 'timeout', rule: 'escalation', source: 'system'});
			const [job] = worker.byTask('soverixCaseNotice');
			const {message, user_id: told} = job!.payload as never as SoverixCaseNoticePayload;
			const payload = {content: message};
			expect(told).toBe(member.userId);
			expect(payload.content).toContain('Test Guild');
			expect(payload.content).toContain('\\<\\@1\\> \\*\\*x\\*\\*');
			expect(payload.content).toContain('60 min');
			const {username} = (await getUserRepository().findUnique(idOf(owner)))!;
			expect(payload.content).not.toContain(username);
			const [entry] = (await audits(AuditLogActionType.MEMBER_UPDATE)).filter((log) =>
				JSON.stringify(log.changes).includes('soverix_case_warned'),
			);
			expect(entry!.reason).toBe('Szidás: <@1> **x**');
		});

		test('can leave the counter alone', async () => {
			const {json} = await warn(owner, member, {reason: 'figyelj oda', counts: false});
			expect(json).toMatchObject({outcome: null, case: {counts: false}});
			expect(await activeWarnings()).toBe(0);
		});

		test('nobody warns themselves, somebody above them, a bot or a stranger', async () => {
			await saveLadder();
			expect((await warn(jr, jr)).json.code).toBe(Codes.TARGET_FORBIDDEN);
			expect((await warn(owner, owner)).json.code).toBe(Codes.TARGET_FORBIDDEN);
			expect((await warn(jr, mod)).json.code).toBe(Codes.TARGET_FORBIDDEN);
			expect((await warn(sr, owner)).json.code).toBe(Codes.TARGET_FORBIDDEN);
			expect((await note(mod, sr)).json.code).toBe(Codes.TARGET_FORBIDDEN);
			await leaveGuild(harness, member.token, guildId);
			expect((await warn()).status).toBe(404);
			expect((await warn(owner, {...member, userId: '1'})).json.code).toBe(Codes.TARGET_INVALID);
			expect(await kinds()).toEqual([]);
		});
	});

	describe('notes, edits and voided cases', () => {
		test('a note tells nobody, and the audit log does not know it', async () => {
			const {json} = await note();
			expect(json).toMatchObject({kind: 'note', text: 'Beszéltem vele', actor: {user_id: owner.userId}});
			expect(worker.byTask('soverixCaseNotice')).toEqual([]);
			await edit(1, 'masik szoveg');
			const log = JSON.stringify((await audits(AuditLogActionType.MEMBER_UPDATE)).map(({changes}) => changes));
			expect(log).toContain('soverix_case_edited');
			expect(log).not.toMatch(/masik|Besz/u);
		});

		test('after somebody left, only for those with a history', async () => {
			await warn();
			for (const account of [member, jr]) await leaveGuild(harness, account.token, guildId);
			expect((await note()).status).toBe(200);
			expect((await note(owner, jr)).status).toBe(404);
			expect(await kinds(`?user_id=${member.userId}`)).toEqual(['note', 'warning']);
		});

		test('the reason of somebody else needs "manage the community", and leaves a trace', async () => {
			await saveLadder();
			await warn(owner, member, {reason: 'regi'});
			expect((await edit(1, 'uj', mod)).status).toBe(403);
			expect((await edit(1, 'uj', jr)).status).toBe(403);
			expect((await edit(1, 'uj', sr)).json).toMatchObject({text: 'uj', edited: {by: {user_id: sr.userId}}});
			await note(mod);
			expect((await edit(2, 'sajat', mod)).json.text).toBe('sajat');
			const changes = (await audits(AuditLogActionType.MEMBER_UPDATE)).map((log) => JSON.stringify(log.changes));
			expect(changes.some((entry) => entry.includes('regi') && entry.includes('uj'))).toBe(true);
			expect((await edit(99, 'x')).json.code).toBe(Codes.UNKNOWN_CASE);
		});

		test('voiding a warning takes it out of the counter, only that one', async () => {
			await automatic('warn');
			await warn();
			expect(await activeWarnings()).toBe(2);
			expect((await voidCase(1)).json).toMatchObject({
				warning_removed: true,
				case: {voided: {by: {user_id: owner.userId}}},
			});
			expect(await activeWarnings()).toBe(1);
			expect((await voidCase(1)).json.code).toBe(Codes.NOT_VOIDABLE);
			expect((await edit(1, 'x')).json.code).toBe(Codes.NOT_EDITABLE);
			await call(owner, 'delete', warningsPath());
			expect((await voidCase(2)).json.warning_removed).toBe(false);
			expect((await call<SoverixCaseSummary>(owner, 'get', `${base()}/members/${member.userId}`)).json).toEqual({
				counts: {reset: 1},
				voided: 2,
			});
			// The member does not leave the list of the warned while one is active.
			await warn();
			await warn();
			await voidCase(5);
			const path = `/guilds/${guildId}/soverix-automation/word-filter/warnings`;
			expect((await call<{total: number}>(owner, 'get', path)).json.total).toBe(1);
			await voidCase(4);
			expect((await call<{total: number}>(owner, 'get', path)).json.total).toBe(0);
		});

		test('voiding a timeout does not end it', async () => {
			const until = new Date(Date.now() + 3_600_000);
			await timeOut(until);
			await voidCase(1);
			expect((await getGuildRepository().getMember(guild(), idOf(member)))?.communicationDisabledUntil).toEqual(until);
		});

		test('a reset shows who did it, and how many there were', async () => {
			await automatic('warn');
			await automatic('warn');
			await call(owner, 'delete', warningsPath());
			expect((await list()).cases[0]).toMatchObject({kind: 'reset', amount: 2, actor: {user_id: owner.userId}});
			// Nothing to reset.
			await call(owner, 'delete', warningsPath());
			expect(await kinds()).toEqual(['reset', 'warning', 'warning']);
		});
	});

	describe('access', () => {
		const paths = () => ({
			list: () => call(jr, 'get', base()),
			member: () => call(jr, 'get', `${base()}/members/${member.userId}`),
			warned: () => call(jr, 'get', `/guilds/${guildId}/soverix-automation/word-filter/warnings`),
			timeouts: () => call(jr, 'get', `/guilds/${guildId}/soverix-automation/word-filter/timeouts`),
			warnings: () => call(jr, 'get', warningsPath()),
			reset: () => call(jr, 'delete', warningsPath()),
			void: () => voidCase(1, jr),
			note: () => note(jr),
		});

		test('Jr. Mod warns, Mod reads too, Sr. Mod does everything', async () => {
			expect((await saveLadder()).status).toBe(200);
			expect(await accessOf(jr)).toEqual({enabled: true, warn: true, view: false, manage: false});
			expect(await accessOf(mod)).toEqual({enabled: true, warn: true, view: true, manage: false});
			expect(await accessOf(sr)).toEqual({enabled: true, warn: true, view: true, manage: true});
			expect(await accessOf(owner)).toEqual({enabled: true, warn: true, view: true, manage: true});
			expect(await accessOf(member)).toEqual({enabled: true, warn: false, view: false, manage: false});

			await automatic('warn');
			const byJr = await warn(jr);
			expect(byJr.status).toBe(200);
			// What the count is belongs to the history.
			expect(byJr.json.outcome).toMatchObject({warnings: null, warning_limit: null});
			expect(byJr.json.case).toMatchObject({editable: false, voidable: false});
			for (const [name, run] of Object.entries(paths())) expect([name, (await run()).status]).toEqual([name, 403]);

			expect((await warn(mod)).json.outcome).toMatchObject({warnings: 3});
			expect((await list('', mod)).cases.length).toBeGreaterThan(0);
			expect((await note(mod)).status).toBe(200);
			expect((await call(mod, 'get', warningsPath())).status).toBe(200);
			expect((await voidCase(1, mod)).status).toBe(403);
			expect((await call(mod, 'delete', warningsPath())).status).toBe(403);

			expect((await warn(sr)).status).toBe(200);
			expect((await voidCase(1, sr)).status).toBe(200);
			expect((await call(sr, 'delete', warningsPath())).status).toBe(200);

			expect((await warn(member, jr)).status).toBe(403);
			expect((await list('', member)).code).toBeDefined();
		});

		test('an empty row follows the permission to time out members', async () => {
			const {id} = await createRole(harness, owner.token, guildId, {
				name: 'timeouts',
				permissions: Permissions.MODERATE_MEMBERS.toString(),
			});
			await addMemberRole(harness, owner.token, guildId, member.userId, id);
			expect(await accessOf(member)).toMatchObject({warn: true, view: true, manage: true});
			await save(settings({}, {view: [roles.mod]}));
			// The other rows stay as they were, and whoever voids sees everything.
			expect(await accessOf(member)).toMatchObject({warn: true, view: true, manage: true});
			await save(settings({}, {view: [roles.mod], manage: [roles.sr]}));
			expect(await accessOf(member)).toMatchObject({warn: true, view: false, manage: false});
			expect(await accessOf(mod)).toMatchObject({warn: false, view: true, manage: false});
			expect((await call(member, 'get', warningsPath())).status).toBe(403);
		});

		test('it holds while the case log is off', async () => {
			await saveLadder();
			await setSoverixWordFilterSwitch(true);
			await save(settings({enabled: false}, {warn: [roles.jr, roles.mod], view: [roles.mod], manage: [roles.sr]}));
			await caseLog.setSwitchedOn(false);
			expect((await call(jr, 'get', warningsPath())).status).toBe(403);
			expect((await call(mod, 'get', warningsPath())).status).toBe(200);
			expect((await call(mod, 'delete', warningsPath())).status).toBe(403);
		});

		test('an administrator can do everything, and a deleted role falls out', async () => {
			const {id} = await createRole(harness, owner.token, guildId, {
				name: 'admin',
				permissions: Permissions.ADMINISTRATOR.toString(),
			});
			await addMemberRole(harness, owner.token, guildId, member.userId, id);
			await save(settings({}, {warn: [roles.jr], view: [roles.jr, roles.mod], manage: [roles.sr]}));
			expect(await accessOf(member)).toMatchObject({warn: true, view: true, manage: true});
			await createBuilder(harness, owner.token).delete(`/guilds/${guildId}/roles/${roles.jr}`).expect(204).execute();
			const {json} = await call<SoverixCaseSettingsResponse>(owner, 'get', `${base()}/settings`);
			expect(json.access).toEqual({warn: [], view: [roles.mod], manage: [roles.sr]});
			// A page that was open since before.
			const saved = await save(settings({}, {warn: [roles.jr], view: [roles.jr, roles.mod], manage: [roles.sr]}));
			expect(saved.json.access).toEqual({warn: [], view: [roles.mod], manage: [roles.sr]});
			expect(saved.json.locked_access).toEqual(['warn']);
		});

		describe('a row whose roles were all deleted', () => {
			const read = async () => (await call<SoverixCaseSettingsResponse>(owner, 'get', `${base()}/settings`)).json;
			const remove = (id: string) =>
				createBuilder(harness, owner.token).delete(`/guilds/${guildId}/roles/${id}`).expect(204).execute();

			beforeEach(async () => {
				const {id} = await createRole(harness, owner.token, guildId, {
					name: 'timeouts',
					permissions: Permissions.MODERATE_MEMBERS.toString(),
				});
				await addMemberRole(harness, owner.token, guildId, member.userId, id);
			});

			test('stays closed for those who can time out members, not for the owner and administrators', async () => {
				await save(settings({}, {warn: [roles.jr], view: [roles.jr, roles.mod], manage: [roles.jr]}));
				await remove(roles.jr);
				expect(await read()).toMatchObject({access: {warn: [], manage: []}, locked_access: ['warn', 'manage']});
				expect(await accessOf(member)).toMatchObject({warn: false, view: false, manage: false});
				expect((await warn(member, jr)).status).toBe(403);
				expect((await call(member, 'delete', warningsPath(jr))).status).toBe(403);
				await remove(roles.mod);
				expect((await read()).locked_access).toEqual(['warn', 'view', 'manage']);
				expect((await call(member, 'get', base())).status).toBe(403);
				expect(await accessOf(owner)).toMatchObject({warn: true, view: true, manage: true});
				const {id} = await createRole(harness, owner.token, guildId, {
					name: 'admin',
					permissions: Permissions.ADMINISTRATOR.toString(),
				});
				await addMemberRole(harness, owner.token, guildId, mod.userId, id);
				expect(await accessOf(mod)).toMatchObject({warn: true, view: true, manage: true});
			});

			test('no other change opens it, only new roles or an explicit reset do', async () => {
				await save(settings({}, {view: [roles.jr], manage: [roles.sr]}));
				await remove(roles.jr);
				expect((await save(settings({retention_days: 180}, {manage: [roles.sr]}))).json.locked_access).toEqual([
					'view',
				]);
				// A page from before the role was deleted.
				await save(settings({}, {view: [roles.jr], manage: [roles.sr]}));
				expect(await accessOf(member)).toMatchObject({warn: true, view: false});
				const chosen = await save(settings({}, {view: [roles.mod], manage: [roles.sr]}));
				expect(chosen.json.locked_access).toEqual([]);
				expect(await accessOf(mod)).toMatchObject({view: true});
				await remove(roles.mod);
				const reset = await save({...settings({}, {manage: [roles.sr]}), reset_access: ['view']});
				expect(reset.json).toMatchObject({access: {view: []}, locked_access: []});
				expect(await accessOf(member)).toMatchObject({view: true});
				const log = (await audits(AuditLogActionType.GUILD_UPDATE)).map(({changes}) => JSON.stringify(changes));
				expect(log.some((entry) => entry.includes('view_role_ids') && entry.includes(roles.mod))).toBe(true);
				expect((await audits(AuditLogActionType.GUILD_UPDATE))[0]!.changes).toEqual([
					expect.objectContaining({key: 'soverix_cases_view_role_ids', old_value: [roles.mod], new_value: []}),
				]);
			});

			test('a row that was emptied on purpose follows the permission again', async () => {
				await save(settings({}, {view: [roles.jr], manage: [roles.sr]}));
				expect(await accessOf(member)).toMatchObject({view: false});
				expect((await save(settings({}, {manage: [roles.sr]}))).json.locked_access).toEqual([]);
				expect(await accessOf(member)).toMatchObject({view: true});
				// Deleting the role afterwards changes nothing.
				await remove(roles.jr);
				expect(await accessOf(member)).toMatchObject({view: true});
			});
		});

		test('no community sees the cases of another one', async () => {
			await warn();
			const other = await createGuild(harness, member.token, 'Masik');
			await call(member, 'put', `${base(other.id)}/settings`, settings());
			expect((await call(member, 'get', base())).status).toBe(403);
			expect((await call<SoverixCasePage>(member, 'get', base(other.id))).json.cases).toEqual([]);
			expect((await call(member, 'delete', `${base(other.id)}/1`)).json.code).toBe(Codes.UNKNOWN_CASE);
			expect((await call(member, 'patch', `${base(other.id)}/1`, {text: 'x'})).json.code).toBe(Codes.UNKNOWN_CASE);
			const about = await call<SoverixCasePage>(member, 'get', `${base(other.id)}?user_id=${member.userId}`);
			expect(about.json).toEqual({cases: [], next: null});
			const summary = await call(member, 'get', `${base(other.id)}/members/${member.userId}`);
			expect(summary.json).toEqual({counts: {}, voided: 0});
			const stranger = await createGuild(harness, jr.token, 'Harmadik');
			expect((await call(member, 'get', base(stranger.id))).status).toBe(404);
		});
	});

	describe('settings', () => {
		test('need "manage the community", and only reach the roles below the own one', async () => {
			expect((await save(settings({enabled: false}), mod)).status).toBe(403);
			expect((await call(mod, 'get', `${base()}/settings`)).status).toBe(403);
			expect((await save(settings({}, {view: [roles.mod]}), sr)).status).toBe(200);
			expect((await save(settings({}, {view: [roles.mod, roles.sr]}), sr)).json.code).toBe(Codes.ROLE_FORBIDDEN);
			await save(settings({}, {view: [roles.mod, roles.sr]}));
			expect((await save(settings({}, {view: [roles.mod]}), sr)).json.code).toBe(Codes.ROLE_FORBIDDEN);
			expect((await save(settings({}, {view: [roles.sr]}), sr)).status).toBe(200);
			expect((await save(settings({}, {view: [guildId]}))).json.code).toBe(Codes.ROLE_INVALID);
			expect((await save(settings({}, {view: ['12345']}))).json.code).toBe(Codes.ROLE_INVALID);
			const {json} = await call<SoverixCaseSettingsResponse>(sr, 'get', `${base()}/settings`);
			expect(json.manageable_role_ids.sort()).toEqual([roles.jr, roles.mod].sort());
		});

		test('every change is in the audit log', async () => {
			await saveLadder();
			await saveLadder();
			const [entry, ...rest] = (await audits(AuditLogActionType.GUILD_UPDATE)).filter((log) =>
				JSON.stringify(log.changes).includes('soverix_cases_warn_role_ids'),
			);
			expect(rest).toEqual([]);
			expect(entry!.changes).toEqual(
				expect.arrayContaining([
					expect.objectContaining({key: 'soverix_cases_manage_role_ids', old_value: [], new_value: [roles.sr]}),
				]),
			);
		});

		test('a shorter retention needs the access to void', async () => {
			expect((await save(settings({retention_days: 90}), sr)).json.code).toBe(Codes.RETENTION_FORBIDDEN);
			await save(settings({}, {manage: [roles.sr]}));
			const {status, json} = await save(settings({retention_days: 90}, {manage: [roles.sr]}), sr);
			expect([status, json.retention_days, json.can_shorten]).toEqual([200, 90, true]);
			expect((await save({...settings(), retention_days: 30})).status).toBe(400);
		});

		test('tells which roles see the offences in the audit log or in a log channel', async () => {
			await setSoverixWordFilterSwitch(true);
			await setSoverixProtectionSwitch(true);
			const log = (await createChannel(harness, owner.token, guildId, 'log')).id;
			const view = Permissions.VIEW_CHANNEL.toString();
			await createPermissionOverwrite(harness, owner.token, log, guildId, {type: 0, allow: '0', deny: view});
			await createPermissionOverwrite(harness, owner.token, log, roles.mod, {type: 0, allow: view, deny: '0'});
			await createBuilder(harness, owner.token)
				.put(`/guilds/${guildId}/soverix-automation/word-filter`)
				.body({
					enabled: true,
					log_channel_id: log,
					action: 'block',
					accents: true,
					exempt_moderators: true,
					exempt_role_ids: [],
					exempt_channel_ids: [],
					entries: {add: [], change: [], remove: []},
					allowed: {add: [], remove: []},
				})
				.expect(200)
				.execute();
			const {json} = await call<SoverixCaseSettingsResponse>(owner, 'get', `${base()}/settings`);
			expect(json.log_readers.sort((a, b) => Number(b.audit_log) - Number(a.audit_log))).toEqual([
				{role_id: roles.jr, audit_log: true, channel_ids: [], can_time_out: false},
				{role_id: roles.mod, audit_log: false, channel_ids: [log], can_time_out: false},
			]);
		});
	});

	describe('the list', () => {
		test('has filters and pages', async () => {
			for (let index = 0; index < 23; index++) await note(owner, index % 2 ? member : jr, `n${index}`);
			await warn(owner, member);
			await saveLadder();
			await warn(mod, member);
			const first = await list();
			expect(first.cases.map(({number}) => number)).toEqual(Array.from({length: 20}, (_, index) => 25 - index));
			const second = await list(`?before=${first.next}`);
			expect(second.cases.map(({number}) => number)).toEqual([5, 4, 3, 2, 1]);
			expect(second.next).toBeNull();
			expect(await kinds('?kind=warning')).toEqual(['warning', 'warning']);
			expect((await list(`?actor_id=${mod.userId}`)).cases.map(({number}) => number)).toEqual([25]);
			expect((await list(`?actor_id=${mod.userId}&user_id=${member.userId}`)).cases).toHaveLength(1);
			expect((await list(`?actor_id=${mod.userId}&user_id=${jr.userId}`)).cases).toEqual([]);
			expect((await list(`?user_id=${jr.userId}`)).cases).toHaveLength(12);
			await age(1, 10);
			const day = new Date(Date.now() - 5 * DAY).toISOString();
			expect((await list(`?to=${day}`)).cases.map(({number}) => number)).toEqual([1]);
			expect((await list(`?from=${day}&user_id=${jr.userId}`)).cases).toHaveLength(11);
		});
	});

	describe('how long cases live', () => {
		test('old ones cannot be read, and the worker deletes them', async () => {
			for (let index = 0; index < 3; index++) await note();
			await age(1, 366);
			await age(2, 200);
			expect((await list()).cases.map(({number}) => number)).toEqual([3, 2]);
			expect((await edit(1, 'x')).json.code).toBe(Codes.UNKNOWN_CASE);
			expect(await purgeSoverixCases()).toBe(1);
			expect(await caseLog.get(guild(), 1)).toBeNull();
			await save(settings({retention_days: 180}));
			expect((await list()).cases.map(({number}) => number)).toEqual([3]);
			await caseLog.setSwitchedOn(false);
			expect(await purgeSoverixCases()).toBe(1);
			await caseLog.setSwitchedOn(true);
			expect((await call(owner, 'get', `${base()}/members/${member.userId}`)).json).toEqual({
				counts: {note: 1},
				voided: 0,
			});
		});

		test('deletes in batches, and a deleted community leaves nothing', async () => {
			await note();
			const row = (await caseLog.get(guild(), 1))!;
			const old = new Date(Date.now() - 400 * DAY);
			for (let number = 2; number <= 450; number++) await caseLog.save({...row, case_number: number, created_at: old});
			await caseLog.save({...row, created_at: old});
			const remove = vi.spyOn(caseLog, 'delete');
			expect(await purgeSoverixCases()).toBe(450);
			expect(remove.mock.calls.map(([rows]) => rows.length)).toEqual([200, 200, 50]);
			await note();
			await onSoverixAutomationGuildDeleted(guild());
			expect(await purgeSoverixCases()).toBe(1);
			expect(await caseLog.listGuilds()).toEqual([]);
			expect(await caseLog.listAbout(idOf(member))).toEqual([]);
		});
	});

	describe('accounts', () => {
		test('the export has the cases about the user, with the notes, without the moderators', async () => {
			await warn(owner, member, {reason: 'indok'});
			await note(owner, member, 'megjegyzes');
			await note(owner, jr, 'masrol szol');
			const file = (await collectSoverixUserData(idOf(member))).find(
				({name}) => name === 'soverix/moderation_cases.json',
			);
			expect(file!.data).toMatchObject([
				{guild_id: guildId, number: 1, kind: 'warning', text: 'indok'},
				{number: 2, kind: 'note', text: 'megjegyzes'},
			]);
			const text = JSON.stringify(file!.data);
			expect(text).not.toContain(owner.userId);
			expect(text).not.toContain('masrol');
			expect(await collectSoverixUserData(idOf(sr))).toEqual([]);
		});

		test('leaving keeps the cases, deleting the account does not', async () => {
			await warn();
			await leaveGuild(harness, member.token, guildId);
			expect(await kinds()).toEqual(['warning']);
			await deleteSoverixCaseData(idOf(member));
			expect(await kinds()).toEqual([]);
			expect(await activeWarnings()).toBe(0);
		});

		test('a deleted moderator is nobody any more', async () => {
			await saveLadder();
			await warn(sr);
			await warn(owner);
			await edit(2, 'atirva', sr);
			await voidCase(2, sr);
			await deleteSoverixCaseData(idOf(sr));
			const {cases} = await list();
			const gone = {user_id: DELETED_USER_ID.toString(), user: null};
			expect(cases).toMatchObject([
				{number: 2, actor: {user_id: owner.userId}, edited: {by: gone}, voided: {by: gone}},
				{number: 1, actor: gone},
			]);
			expect(JSON.stringify(cases)).not.toContain(sr.userId);
			expect((await list(`?actor_id=${sr.userId}`)).cases).toEqual([]);
			const rows: Array<SoverixCaseRow> = await caseLog.listNewest(guild(), Number.MAX_SAFE_INTEGER, 10);
			expect(rows.some((row) => [row.actor_id, row.edited_by, row.voided_by].includes(idOf(sr)))).toBe(false);
		});
	});
});
