// SPDX-License-Identifier: AGPL-3.0-or-later

import {randomUUID} from 'node:crypto';
import type {TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createGuildID, createUserID} from '@app/api/BrandedTypes';
import {addMemberRole, createRole, setupTestGuildWithMembers} from '@app/api/guild/tests/GuildTestUtils';
import {ensureSessionStarted} from '@app/api/message/tests/MessageTestUtils';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {applySoverixWordFilterSanction} from '@app/api/soverix_automation/SoverixWordFilterSanctions';
import {setSoverixWordFilterSwitch} from '@app/api/soverix_automation/SoverixWordFilterService';
import {addSoverixWarning} from '@app/api/soverix_automation/SoverixWordFilterWarnings';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {SoverixWordFilterErrorCodes as Codes} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {
	SoverixWordFilterEscalation,
	SoverixWordFilterMemberWarnings,
	SoverixWordFilterWarningsPage,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

const HOUR = 3_600_000;
const ESCALATION: SoverixWordFilterEscalation = {enabled: true, warnings: 3, hours: 24, timeout_minutes: 60};

describe('Soverix word filter warnings', () => {
	let harness: ApiTestHarness;
	let owner: TestAccount;
	let member: TestAccount;
	let moderator: TestAccount;
	let guildId: string;

	const guild = () => createGuildID(BigInt(guildId));
	const idOf = (account: TestAccount) => createUserID(BigInt(account.userId));
	const base = () => `/guilds/${guildId}/soverix-automation/word-filter`;
	const save = async (escalation: Partial<SoverixWordFilterEscalation>, token = owner.token) =>
		(
			await createBuilder<{code?: string}>(harness, token)
				.put(base())
				.body({
					enabled: true,
					log_channel_id: null,
					action: 'block',
					escalation: {...ESCALATION, ...escalation},
					accents: true,
					exempt_moderators: false,
					exempt_role_ids: [],
					exempt_channel_ids: [],
					entries: {add: [], change: [], remove: []},
					allowed: {add: [], remove: []},
				})
				.executeRaw()
		).json.code;
	const list = (page = 1, token = owner.token) =>
		createBuilder<SoverixWordFilterWarningsPage>(harness, token).get(`${base()}/warnings?page=${page}`).execute();
	const warningsOf = (account = member) =>
		createBuilder<SoverixWordFilterMemberWarnings>(harness, owner.token)
			.get(`${base()}/warnings/${account.userId}`)
			.execute();
	const reset = (account = member, token = owner.token) =>
		createBuilder<{cleared: number}>(harness, token).delete(`${base()}/warnings/${account.userId}`).execute();
	/** A warning that was given so many hours ago, as addSoverixWarning stores it. */
	const warn = async (hoursAgo = 0, userId = idOf(member)) => {
		const kv = getKVClient();
		const time = Date.now() - hoursAgo * HOUR;
		await kv.zadd(`svx:wf:warn:${guildId}:${userId}`, time, `${time}:${randomUUID()}`);
		await kv.expire(`svx:wf:warn:${guildId}:${userId}`, 24 * 3600);
		const index = `svx:wf:warned:${guildId}`;
		const newer = await kv.zrangebyscore(index, time, '+inf');
		if (!newer.includes(userId.toString())) await kv.zadd(index, time, userId.toString());
		await kv.expire(index, 24 * 3600);
	};
	const giveRole = async (account: TestAccount, permissions: bigint) => {
		const role = await createRole(harness, owner.token, guildId, {name: 'role', permissions: permissions.toString()});
		await addMemberRole(harness, owner.token, guildId, account.userId, role.id);
	};
	const audits = async () =>
		(await getGuildRepository().listAuditLogs({guildId: guild(), limit: 50})).filter(
			(log) => log.actionType === AuditLogActionType.MEMBER_UPDATE,
		);

	beforeEach(async () => {
		harness = await createApiTestHarness();
		const setup = await setupTestGuildWithMembers(harness, 2);
		owner = setup.owner;
		member = setup.members[0]!;
		moderator = setup.members[1]!;
		guildId = setup.guild.id;
		for (const account of [owner, member, moderator]) await ensureSessionStarted(harness, account.token);
		await automation.setEnabled(true);
		await setSoverixWordFilterSwitch(true);
		await save({});
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		await harness?.shutdown();
	});

	test('an empty list', async () => {
		expect(await list()).toEqual({total: 0, page: 1, pages: 1, limit: 3, members: []});
		expect(await warningsOf()).toEqual({count: 0, last_at: null, next_expires_at: null, expires_at: null});
	});

	test('lists the members with the latest warning first, and when the warnings end', async () => {
		await warn(20);
		await warn(2);
		await warn(1, idOf(moderator));
		const {total, members} = await list();
		expect(total).toBe(2);
		expect(members.map(({user_id, count}) => [user_id, count])).toEqual([
			[moderator.userId, 1],
			[member.userId, 2],
		]);
		const entry = members[1]!;
		expect(entry.user).toMatchObject({id: member.userId, username: expect.any(String)});
		expect(entry.user).not.toHaveProperty('email');
		const last = Date.parse(entry.last_at!);
		expect(Math.abs(Date.now() - 2 * HOUR - last)).toBeLessThan(60_000);
		expect(Date.parse(entry.expires_at!) - last).toBe(24 * HOUR);
		expect(Math.abs(Date.parse(entry.next_expires_at!) - (last + 6 * HOUR))).toBeLessThan(60_000);
		expect(await warningsOf()).toMatchObject({count: 2, last_at: entry.last_at, expires_at: entry.expires_at});
		await save({enabled: false});
		expect((await list()).limit).toBeNull();
	});

	test('has pages, and a page after the last one is the last one', async () => {
		for (let index = 0; index < 12; index++) await warn(index, createUserID(BigInt(1000 + index)));
		const first = await list();
		expect(first).toMatchObject({total: 12, page: 1, pages: 2});
		expect(first.members.map(({user_id}) => user_id)).toEqual(Array.from({length: 10}, (_, i) => String(1000 + i)));
		// These accounts do not exist.
		expect(first.members[0]!.user).toBeNull();
		expect((await list(2)).members.map(({user_id}) => user_id)).toEqual(['1010', '1011']);
		expect(await list(9)).toMatchObject({page: 2, pages: 2});
	});

	test('every warning ends on its own, and the index ends too', async () => {
		await warn(25);
		await warn(1);
		await warn(30, idOf(moderator));
		expect(await warningsOf()).toMatchObject({count: 1});
		expect((await list()).members.map(({user_id}) => user_id)).toEqual([member.userId]);
		expect(await getKVClient().ttl(`svx:wf:warned:${guildId}`)).toBeGreaterThan(0);
	});

	test('a new warning drops the ended ones from the index', async () => {
		await warn(30, idOf(moderator));
		await addSoverixWarning(guild(), idOf(member), 24);
		expect(await getKVClient().zrangebyscore(`svx:wf:warned:${guildId}`, '-inf', '+inf')).toEqual([member.userId]);
	});

	test('never searches the keys of Valkey', async () => {
		await warn();
		const scan = vi.spyOn(getKVClient(), 'scan');
		await list();
		await warningsOf();
		await reset();
		expect(scan).not.toHaveBeenCalled();
	});

	test('a reset clears the warnings, tells the audit log, and keeps a running timeout', async () => {
		const until = new Date(Date.now() + HOUR);
		const row = (await getGuildRepository().getMember(guild(), idOf(member)))!.toRow();
		await getGuildRepository().upsertMember({...row, communication_disabled_until: until}, row);
		await giveRole(moderator, Permissions.MODERATE_MEMBERS);
		await warn(30);
		await warn(2);
		await warn(1);
		await warn(1, idOf(moderator));
		const before = (await audits()).length;
		expect(await reset(member, moderator.token)).toEqual({cleared: 2});
		expect(await warningsOf()).toMatchObject({count: 0});
		expect((await list()).members.map(({user_id}) => user_id)).toEqual([moderator.userId]);
		const entries = await audits();
		expect(entries).toHaveLength(before + 1);
		expect(entries.find((entry) => JSON.stringify(entry.changes).includes('soverix_words_warnings'))).toMatchObject({
			userId: idOf(moderator),
			targetId: member.userId,
			changes: [{key: 'soverix_words_warnings', old_value: 2, new_value: 0}],
		});
		expect((await getGuildRepository().getMember(guild(), idOf(member)))?.communicationDisabledUntil).toEqual(until);
		// Nothing left: no second entry.
		expect(await reset(member, moderator.token)).toEqual({cleared: 0});
		expect(await audits()).toHaveLength(before + 1);
		// The counting starts again.
		expect(await addSoverixWarning(guild(), idOf(member), 24)).toBe(1);
	});

	test('needs the permission to time out members, and nothing else', async () => {
		await warn();
		const expectStatus = async (status: 200 | 403) => {
			for (const request of [
				createBuilder(harness, moderator.token).get(`${base()}/warnings`),
				createBuilder(harness, moderator.token).get(`${base()}/warnings/${member.userId}`),
				createBuilder(harness, moderator.token).delete(`${base()}/warnings/${member.userId}`),
			]) {
				await request.expect(status).execute();
			}
		};
		await expectStatus(403);
		await giveRole(moderator, Permissions.MANAGE_GUILD);
		await expectStatus(403);
		expect(await warningsOf()).toMatchObject({count: 1});
		await giveRole(moderator, Permissions.MODERATE_MEMBERS);
		await expectStatus(200);
		expect(await warningsOf()).toMatchObject({count: 0});
	});

	test('nobody resets their own warnings or those of a member above them, except the owner', async () => {
		await giveRole(moderator, Permissions.MODERATE_MEMBERS);
		const code = async (account: TestAccount, token: string) =>
			(await createBuilder<{code?: string}>(harness, token).delete(`${base()}/warnings/${account.userId}`).executeRaw())
				.json.code;
		for (const account of [owner, moderator, member]) await warn(0, idOf(account));
		expect(await code(moderator, moderator.token)).toBe(Codes.RESET_FORBIDDEN);
		expect(await code(owner, moderator.token)).toBe(Codes.RESET_FORBIDDEN);
		// The same role: not below.
		const roles = await getGuildRepository().getMember(guild(), idOf(moderator));
		for (const role of roles!.roleIds) {
			await addMemberRole(harness, owner.token, guildId, member.userId, role.toString());
		}
		expect(await code(member, moderator.token)).toBe(Codes.RESET_FORBIDDEN);
		expect(await warningsOf()).toMatchObject({count: 1});
		// Who is no member any more.
		await warn(0, createUserID(1000n));
		expect(
			await createBuilder(harness, moderator.token).delete(`${base()}/warnings/1000`).expect(200).execute(),
		).toEqual({cleared: 1});
		for (const account of [owner, moderator, member]) expect(await reset(account)).toEqual({cleared: 1});
	});

	test('the settings stay closed to a moderator who cannot manage the community', async () => {
		await giveRole(moderator, Permissions.MODERATE_MEMBERS);
		await createBuilder(harness, moderator.token).get(base()).expect(403).execute();
		await createBuilder(harness, moderator.token).get(`${base()}/warnings`).expect(200).execute();
	});

	test('is closed while the word filter is off on the instance', async () => {
		await setSoverixWordFilterSwitch(false);
		const {response, json} = await createBuilder<{code: string}>(harness, owner.token)
			.get(`${base()}/warnings`)
			.executeRaw();
		expect([response.status, json.code]).toEqual([403, Codes.FEATURE_DISABLED]);
	});

	test('the timeout of an escalation takes the member off the list', async () => {
		const sanction = () =>
			applySoverixWordFilterSanction(guild(), idOf(member), {action: 'warn', timeoutMinutes: 60}, ESCALATION);
		await sanction();
		await sanction();
		expect((await list()).total).toBe(1);
		expect(await sanction()).toMatchObject({warnings: 3, timeout: 'applied'});
		expect((await list()).total).toBe(0);
	});

	test('takes every value of the escalation up to its limit', async () => {
		expect(await save({warnings: 20, hours: 720, timeout_minutes: 40320})).toBeUndefined();
		expect(await save({warnings: 2, hours: 1, timeout_minutes: 1})).toBeUndefined();
		for (const wrong of [{warnings: 21}, {warnings: 1}, {hours: 721}, {hours: 0}, {timeout_minutes: 40321}]) {
			expect(await save(wrong)).toBeDefined();
		}
	});

	test('a shorter window ends older warnings, and a longer one never brings them back', async () => {
		await warn(10);
		await warn(3);
		await warn(8, idOf(moderator));
		await save({hours: 6});
		expect(await warningsOf()).toMatchObject({count: 1});
		expect((await list()).total).toBe(1);
		const key = `svx:wf:warn:${guildId}:${member.userId}`;
		expect(await getKVClient().ttl(key)).toBeLessThanOrEqual(3 * 3600 + 1);
		await save({hours: 720});
		expect(await warningsOf()).toMatchObject({count: 1});
		expect((await list()).total).toBe(1);
		// The remaining one lives as long as the new window says.
		expect(await getKVClient().ttl(key)).toBeGreaterThan(716 * 3600);
		expect(await getKVClient().ttl(`svx:wf:warned:${guildId}`)).toBeGreaterThan(716 * 3600);
	});

	test('a lower limit counts from the next warning', async () => {
		await warn(3);
		await warn(2);
		await save({warnings: 2});
		expect(
			(await getGuildRepository().getMember(guild(), idOf(member)))?.communicationDisabledUntil ?? null,
		).toBeNull();
		expect(await warningsOf()).toMatchObject({count: 2});
		expect(
			await applySoverixWordFilterSanction(
				guild(),
				idOf(member),
				{action: 'warn', timeoutMinutes: 60},
				{...ESCALATION, warnings: 2},
			),
		).toMatchObject({warnings: 3, warning_limit: 2, timeout: 'applied'});
	});

	test('the window cannot be a way around the permission to clear warnings', async () => {
		await giveRole(moderator, Permissions.MANAGE_GUILD);
		await warn(5);
		expect(await save({enabled: false, hours: 1}, moderator.token)).toBe(Codes.TIMEOUT_FORBIDDEN);
		expect(await warningsOf()).toMatchObject({count: 1});
		expect(await save({enabled: false}, moderator.token)).toBeUndefined();
	});
});
