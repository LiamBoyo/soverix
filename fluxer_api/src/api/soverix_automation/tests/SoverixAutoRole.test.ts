// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createGuildID, createUserID} from '@app/api/BrandedTypes';
import {setGuildFeatures} from '@app/api/channel/tests/AnnouncementTestUtils';
import {createTestGuildStack} from '@app/api/channel/tests/CrosspostTestUtils';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import {
	acceptInvite,
	addMemberRole,
	createChannel,
	createChannelInvite,
	createRole,
	getMember,
	leaveGuild,
	removeMemberRole,
	setupTestGuildWithMembers,
	updateGuild,
	updateRole,
	updateRolePositions,
} from '@app/api/guild/tests/GuildTestUtils';
import {getGuildRepository, getInstanceConfigRepository} from '@app/api/middleware/ServiceSingletons';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {soverixAutoRoleRepository as autoRoles} from '@app/api/soverix_automation/SoverixAutoRoleRepository';
import {hasSoverixAutoRoleWork, runSoverixAutoRoleTick} from '@app/api/soverix_automation/SoverixAutoRoleWorker';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {createTestWorkerHelpers} from '@app/api/test/SyncTaskWorkerService';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {GuildFeatures, GuildVerificationLevel} from '@fluxer/constants/src/GuildConstants';
import type {SoverixAutoRoleResponse} from '@fluxer/schema/src/domains/guild/SoverixAutoRoleSchemas';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

describe('Soverix automatic roles', () => {
	let harness: ApiTestHarness;
	let owner: TestAccount;
	let member: TestAccount;
	let guildId: string;
	let invite: string;
	let roleId: string;
	let acceptId: string;

	const path = () => `/guilds/${guildId}/soverix-automation/auto-role`;
	const save = (patch: Record<string, unknown> = {}, token = owner.token) =>
		createBuilder(harness, token)
			.put(path())
			.body({enabled: true, role_ids: [roleId], delay_minutes: 0, accept_role_id: null, ...patch})
			.executeRaw();
	const settings = () => createBuilder<SoverixAutoRoleResponse>(harness, owner.token).get(path()).execute();
	const codeOf = async (result: ReturnType<typeof save>) => ((await result).json as {code: string}).code;
	const join = async (account?: TestAccount) => {
		const joining = account ?? (await createTestAccount(harness));
		await acceptInvite(harness, joining.token, invite);
		return joining;
	};
	const pass = (time: number) => vi.setSystemTime(Date.now() + time);
	/** A tick after the short delay of the events. */
	const tick = async () => {
		pass(5000);
		return await runSoverixAutoRoleTick({
			guildService: createTestGuildStack().guildService,
			logger: createTestWorkerHelpers().logger,
		});
	};
	/** Saves, and lets the worker find everyone who already waits. The next tick looks at them. */
	const saved = async (patch: Record<string, unknown> = {}) => {
		expect((await save(patch)).response.status).toBe(200);
		await tick();
	};
	const rolesOf = async ({userId}: TestAccount) => (await getMember(harness, owner.token, guildId, userId)).roles;
	const waiting = async ({userId}: TestAccount) =>
		(await autoRoles.getMember(createGuildID(BigInt(guildId)), createUserID(BigInt(userId)))) !== null;
	const pick = (account: TestAccount, role = acceptId) =>
		createBuilder(harness, account.token)
			.put(`/guilds/${guildId}/members/@me/roles/${role}`)
			.body(null)
			.expect(204)
			.execute();
	const unpick = (account: TestAccount) =>
		createBuilder(harness, account.token)
			.delete(`/guilds/${guildId}/members/@me/roles/${acceptId}`)
			.expect(204)
			.execute();
	const setSections = (roleIds: Array<string>, required: Array<string> = []) =>
		createBuilder(harness, owner.token)
			.put(`/guilds/${guildId}/self-assignable-roles`)
			.body({
				sections: roleIds.length ? [{roles: roleIds.map((id) => ({id})), required_role_ids: required}] : [],
			})
			.executeRaw();
	const setSelfAssignable = async (enabled: boolean) => {
		await getInstanceConfigRepository().updateSelfAssignableRolesConfig({enabled, user_basis_points: 10000});
	};
	const offerAcceptRole = async () => {
		await setSelfAssignable(true);
		expect((await setSections([acceptId])).response.status).toBe(200);
		await setGuildFeatures(harness, guildId, {add: [GuildFeatures.SELF_ASSIGNABLE_ROLES_ENABLED]});
	};

	beforeEach(async () => {
		harness = await createApiTestHarness();
		vi.useFakeTimers({toFake: ['Date'], now: Date.now()});
		const setup = await setupTestGuildWithMembers(harness, 1);
		owner = setup.owner;
		member = setup.members[0]!;
		guildId = setup.guild.id;
		const channel = await createChannel(harness, owner.token, guildId, 'general');
		invite = (await createChannelInvite(harness, owner.token, channel.id)).code;
		roleId = (await createRole(harness, owner.token, guildId, {name: 'Member'})).id;
		acceptId = (await createRole(harness, owner.token, guildId, {name: 'Accepted'})).id;
		await automation.setEnabled(true);
		await autoRoles.setSwitchedOn(true);
	});
	afterEach(async () => {
		vi.useRealTimers();
		await harness?.shutdown();
	});

	test('is off by default, for the instance and for the community', async () => {
		expect(await settings()).toEqual({
			enabled: false,
			role_ids: [],
			delay_minutes: 0,
			accept_role_id: null,
			accept_rules: false,
			rules_available: false,
			problems: [],
			accept_available: false,
			accept_role_options: [],
		});
		const joined = await join();
		expect(await waiting(joined)).toBe(false);
		await autoRoles.setSwitchedOn(false);
		expect(await codeOf(save())).toBe('SOVERIX_AUTO_ROLE_DISABLED');
		await autoRoles.setSwitchedOn(true);
		await automation.setEnabled(false);
		expect((await save()).response.status).toBe(403);
	});

	test('gives the roles to new members only, as the system account', async () => {
		const second = (await createRole(harness, owner.token, guildId, {name: 'Second'})).id;
		await saved({role_ids: [roleId, second]});
		const joined = await join();
		expect(await tick()).toBe(1);
		expect((await rolesOf(joined)).sort()).toEqual([roleId, second].sort());
		expect(await rolesOf(member)).toEqual([]);
		expect(await waiting(joined)).toBe(false);
		expect(await hasSoverixAutoRoleWork()).toBe(false);
		const logs = await getGuildRepository().listAuditLogs({guildId: createGuildID(BigInt(guildId)), limit: 50});
		const given = logs.filter((log) => log.actionType === AuditLogActionType.MEMBER_ROLE_UPDATE);
		expect(given.map((log) => log.userId)).toEqual([SYSTEM_USER_ID, SYSTEM_USER_ID]);
	});

	test('waits for the delay, however long it is', async () => {
		await saved({delay_minutes: 30 * 24 * 60});
		const joined = await join();
		expect(await tick()).toBe(0);
		// Nothing asks about the member until then.
		expect(await hasSoverixAutoRoleWork()).toBe(false);
		pass(29 * DAY);
		expect(await hasSoverixAutoRoleWork()).toBe(false);
		pass(DAY + MINUTE);
		expect(await hasSoverixAutoRoleWork()).toBe(true);
		expect(await tick()).toBe(1);
		const row = await getGuildRepository().getMember(
			createGuildID(BigInt(guildId)),
			createUserID(BigInt(joined.userId)),
		);
		expect([...row!.roleIds].map(String)).toEqual([roleId]);
	});

	test('a shorter delay counts for who is already waiting', async () => {
		await saved({delay_minutes: 600});
		const joined = await join();
		await tick();
		await saved({delay_minutes: 0});
		expect(await tick()).toBe(1);
		expect(await rolesOf(joined)).toEqual([roleId]);
	});

	test('waits for the verification level, also when the member has another role', async () => {
		await updateGuild(harness, owner.token, guildId, {verification_level: GuildVerificationLevel.HIGH});
		await saved();
		const joined = await join();
		const other = (await createRole(harness, owner.token, guildId, {name: 'Other'})).id;
		await addMemberRole(harness, owner.token, guildId, joined.userId, other);
		expect(await tick()).toBe(0);
		pass(9 * MINUTE);
		expect(await tick()).toBe(0);
		pass(MINUTE);
		expect(await tick()).toBe(1);
		expect(await rolesOf(joined)).toContain(roleId);
	});

	test('waits for a verified email, and goes on when it is verified', async () => {
		await updateGuild(harness, owner.token, guildId, {verification_level: GuildVerificationLevel.LOW});
		await saved();
		const account = await createTestAccount(harness);
		const joined = await join(account);
		const flags = (body: Record<string, unknown>) =>
			createBuilder(harness, '').post(`/test/users/${account.userId}/security-flags`).body(body).execute();
		await flags({email_verified: false});
		expect(await tick()).toBe(0);
		expect(await hasSoverixAutoRoleWork()).toBe(false);
		await flags({email_verified: true});
		expect(await tick()).toBe(1);
		expect(await rolesOf(joined)).toEqual([roleId]);
	});

	test('waits for the accept role without asking again, as long as it takes', async () => {
		await offerAcceptRole();
		await saved({accept_role_id: acceptId});
		const joined = await join();
		expect(await tick()).toBe(0);
		pass(20 * DAY);
		expect(await hasSoverixAutoRoleWork()).toBe(false);
		expect(await waiting(joined)).toBe(true);
		vi.setSystemTime(Date.now() - 20 * DAY);
		await pick(joined);
		expect(await tick()).toBe(1);
		expect((await rolesOf(joined)).sort()).toEqual([roleId, acceptId].sort());
	});

	test('gives a role once when the member is due twice', async () => {
		await saved();
		const joined = await join();
		const [guild, user] = [createGuildID(BigInt(guildId)), createUserID(BigInt(joined.userId))];
		await autoRoles.schedule(guild, user, Date.now() + 5000);
		pass(5000);
		expect(await tick()).toBe(1);
		const logs = await getGuildRepository().listAuditLogs({guildId: guild, limit: 50});
		expect(logs.filter((log) => log.actionType === AuditLogActionType.MEMBER_ROLE_UPDATE)).toHaveLength(1);
		expect(await hasSoverixAutoRoleWork()).toBe(false);
	});

	test('accepting early does not shorten the delay', async () => {
		await offerAcceptRole();
		await saved({accept_role_id: acceptId, delay_minutes: 10});
		const joined = await join();
		await pick(joined);
		expect(await tick()).toBe(0);
		pass(10 * MINUTE);
		expect(await tick()).toBe(1);
	});

	test('taking the acceptance back before the end of the delay stops it', async () => {
		await offerAcceptRole();
		await saved({accept_role_id: acceptId, delay_minutes: 10});
		const joined = await join();
		await pick(joined);
		await tick();
		await unpick(joined);
		pass(10 * MINUTE);
		expect(await tick()).toBe(0);
		expect(await rolesOf(joined)).toEqual([]);
		await pick(joined);
		expect(await tick()).toBe(1);
	});

	test('the automatic role stays when the accept role is dropped later', async () => {
		await offerAcceptRole();
		await saved({accept_role_id: acceptId});
		const joined = await join();
		await pick(joined);
		await tick();
		await unpick(joined);
		await tick();
		expect(await rolesOf(joined)).toEqual([roleId]);
	});

	test('a role that was taken away is not given back', async () => {
		await offerAcceptRole();
		await saved({accept_role_id: acceptId});
		const [after, before] = [await join(), await join()];
		await pick(after);
		await tick();
		await removeMemberRole(harness, owner.token, guildId, after.userId, roleId);
		await unpick(after);
		await pick(after);
		// A moderator gave it by hand and took it back while the member was still waiting.
		await addMemberRole(harness, owner.token, guildId, before.userId, roleId);
		await removeMemberRole(harness, owner.token, guildId, before.userId, roleId);
		await pick(before);
		await saved({accept_role_id: acceptId, delay_minutes: 1});
		await tick();
		pass(2 * MINUTE);
		await tick();
		expect(await rolesOf(after)).toEqual([acceptId]);
		expect(await rolesOf(before)).toEqual([acceptId]);
		expect(await waiting(before)).toBe(false);
	});

	test('the accept role must be self-assignable', async () => {
		expect(await codeOf(save({accept_role_id: acceptId}))).toBe('SOVERIX_AUTO_ROLE_ACCEPT_DISABLED');
		await setSelfAssignable(true);
		expect(await codeOf(save({accept_role_id: acceptId}))).toBe('SOVERIX_AUTO_ROLE_ACCEPT_UNAVAILABLE');
		await offerAcceptRole();
		await saved({accept_role_id: acceptId});
		expect(await settings()).toMatchObject({accept_available: true, accept_role_options: [acceptId], problems: []});
		// Nobody without the automatic role could pick it, and nobody gets that before accepting.
		await setSections([acceptId], [roleId]);
		expect((await settings()).problems).toEqual([{code: 'accept_not_self_assignable', role_id: acceptId}]);
		await setSections([acceptId]);
		expect(await codeOf(save({accept_role_id: acceptId, role_ids: [acceptId]}))).toBe(
			'SOVERIX_AUTO_ROLE_ACCEPT_UNAVAILABLE',
		);
		await setSelfAssignable(false);
		expect(await settings()).toMatchObject({
			accept_available: false,
			accept_role_options: [],
			problems: [{code: 'accept_disabled', role_id: acceptId}],
		});
	});

	test('stops while the accept role is not self-assignable, and goes on by itself', async () => {
		await offerAcceptRole();
		await saved({accept_role_id: acceptId});
		const joined = await join();
		await pick(joined);
		await setSections([]);
		expect((await settings()).problems).toEqual([{code: 'accept_not_self_assignable', role_id: acceptId}]);
		expect(await tick()).toBe(0);
		expect(await waiting(joined)).toBe(true);
		await setSections([acceptId]);
		pass(5 * MINUTE);
		await tick();
		expect(await tick()).toBe(1);
		expect(await rolesOf(joined)).toContain(roleId);
	});

	test('stops when the accept role is deleted, and the setting can be changed', async () => {
		await offerAcceptRole();
		await saved({accept_role_id: acceptId});
		const joined = await join();
		await createBuilder(harness, owner.token).delete(`/guilds/${guildId}/roles/${acceptId}`).expect(204).execute();
		expect((await settings()).problems).toEqual([{code: 'accept_missing', role_id: acceptId}]);
		expect(await tick()).toBe(0);
		// Turning it off works with the problem in it.
		await saved({enabled: false, accept_role_id: acceptId});
		await saved();
		expect(await tick()).toBe(1);
		expect(await rolesOf(joined)).toEqual([roleId]);
	});

	test('never gives a dangerous role', async () => {
		const permissions = Permissions.MANAGE_MESSAGES.toString();
		await updateRole(harness, owner.token, guildId, roleId, {permissions});
		expect(await codeOf(save())).toBe('SOVERIX_AUTO_ROLE_ROLE_DANGEROUS');
		await updateRole(harness, owner.token, guildId, roleId, {permissions: '0'});
		await saved();
		const joined = await join();
		await updateRole(harness, owner.token, guildId, roleId, {permissions});
		expect(await tick()).toBe(0);
		expect(await rolesOf(joined)).toEqual([]);
		expect((await settings()).problems).toEqual([{code: 'role_dangerous', role_id: roleId}]);
	});

	test('refuses @everyone, unknown roles and an empty list', async () => {
		expect(await codeOf(save({role_ids: [guildId]}))).toBe('SOVERIX_AUTO_ROLE_ROLE_UNAVAILABLE');
		expect(await codeOf(save({role_ids: ['123']}))).toBe('SOVERIX_AUTO_ROLE_ROLE_UNAVAILABLE');
		expect(await codeOf(save({role_ids: []}))).toBe('SOVERIX_AUTO_ROLE_INCOMPLETE');
		expect((await save({delay_minutes: 30 * 24 * 60 + 1})).response.status).toBe(400);
	});

	test('needs both permissions, and only roles below the editor', async () => {
		const grant = async (permissions: bigint) => {
			const {id} = await createRole(harness, owner.token, guildId, {
				name: 'Staff',
				permissions: permissions.toString(),
			});
			await addMemberRole(harness, owner.token, guildId, member.userId, id);
			return id;
		};
		expect((await save({}, member.token)).response.status).toBe(403);
		const manager = await grant(Permissions.MANAGE_GUILD);
		expect((await save({}, member.token)).response.status).toBe(403);
		const staff = await grant(Permissions.MANAGE_ROLES);
		await updateRolePositions(harness, owner.token, guildId, [
			{id: roleId, position: 4},
			{id: staff, position: 3},
			{id: manager, position: 2},
			{id: acceptId, position: 1},
		]);
		expect(await codeOf(save({}, member.token))).toBe('SOVERIX_AUTO_ROLE_ROLE_FORBIDDEN');
		expect((await save({role_ids: [acceptId]}, member.token)).response.status).toBe(200);
	});

	test('waits during a raid and during a timeout', async () => {
		await saved();
		const [calm, limited] = [await join(), await join()];
		const timeout = (until: string | null) =>
			createBuilder(harness, owner.token)
				.patch(`/guilds/${guildId}/members/${limited.userId}`)
				.body({communication_disabled_until: until})
				.execute();
		await timeout(new Date(Date.now() + 5 * DAY).toISOString());
		await setGuildFeatures(harness, guildId, {add: [GuildFeatures.RAID_DETECTED]});
		expect(await tick()).toBe(0);
		await setGuildFeatures(harness, guildId, {remove: [GuildFeatures.RAID_DETECTED]});
		pass(5 * MINUTE);
		await tick();
		expect(await tick()).toBe(1);
		expect(await rolesOf(calm)).toEqual([roleId]);
		expect(await rolesOf(limited)).toEqual([]);
		// A moderator ends it early.
		await timeout(null);
		expect(await tick()).toBe(1);
		expect(await rolesOf(limited)).toEqual([roleId]);
	});

	test('forgets who left, and starts again when they come back', async () => {
		await saved({delay_minutes: 10});
		const joined = await join();
		await tick();
		pass(8 * MINUTE);
		await leaveGuild(harness, joined.token, guildId);
		expect(await waiting(joined)).toBe(false);
		await join(joined);
		pass(5 * MINUTE);
		expect(await tick()).toBe(0);
		pass(5 * MINUTE);
		expect(await tick()).toBe(1);
	});

	test('keeps the waiting members while it is turned off', async () => {
		await saved();
		const [first, second] = [await join(), await join()];
		await autoRoles.setSwitchedOn(false);
		expect(await hasSoverixAutoRoleWork()).toBe(false);
		expect(await tick()).toBe(0);
		await autoRoles.setSwitchedOn(true);
		await saved({enabled: false});
		expect(await tick()).toBe(0);
		await saved();
		expect(await tick()).toBe(2);
		expect(await rolesOf(first)).toEqual([roleId]);
		expect(await rolesOf(second)).toEqual([roleId]);
	});
});
