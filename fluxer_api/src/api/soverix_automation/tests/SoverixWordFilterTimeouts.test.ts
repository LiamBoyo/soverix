// SPDX-License-Identifier: AGPL-3.0-or-later

import type {TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createGuildID, createUserID} from '@app/api/BrandedTypes';
import {addMemberRole, createRole, setupTestGuildWithMembers} from '@app/api/guild/tests/GuildTestUtils';
import {ensureSessionStarted} from '@app/api/message/tests/MessageTestUtils';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {timeOutSoverixMember} from '@app/api/soverix_automation/SoverixWordFilterSanctions';
import {setSoverixWordFilterSwitch} from '@app/api/soverix_automation/SoverixWordFilterService';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import type {SoverixWordFilterTimeoutsPage} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

const MINUTE = 60_000;

describe('Soverix word filter timeouts', () => {
	let harness: ApiTestHarness;
	let owner: TestAccount;
	let member: TestAccount;
	let moderator: TestAccount;
	let guildId: string;

	const guild = () => createGuildID(BigInt(guildId));
	const idOf = (account: TestAccount) => createUserID(BigInt(account.userId));
	const path = (page = 1) => `/guilds/${guildId}/soverix-automation/word-filter/timeouts?page=${page}`;
	const list = (token = owner.token, page = 1) =>
		createBuilder<SoverixWordFilterTimeoutsPage>(harness, token).get(path(page)).execute();
	const statusOf = async (token: string) =>
		(await createBuilder(harness, token).get(path()).executeRaw()).response.status;
	/** What the button of the list sends. */
	const setTimeoutOf = async (until: string | null, token: string, account = member) =>
		(
			await createBuilder(harness, token)
				.patch(`/guilds/${guildId}/members/${account.userId}`)
				.body({communication_disabled_until: until})
				.executeRaw()
		).response.status;
	const timeOut = (account = member, minutes = 60) => timeOutSoverixMember(guild(), idOf(account), minutes);
	const giveRole = async (account: TestAccount, permissions: bigint) => {
		const role = await createRole(harness, owner.token, guildId, {name: 'role', permissions: permissions.toString()});
		await addMemberRole(harness, owner.token, guildId, account.userId, role.id);
	};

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
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		await harness?.shutdown();
	});

	test('lists who is timed out by the filter, the first to end first', async () => {
		expect(await list()).toEqual({total: 0, page: 1, pages: 1, members: []});
		await timeOut(moderator, 120);
		await timeOut(member, 60);
		const {total, members} = await list();
		expect(total).toBe(2);
		expect(members.map(({user_id}) => user_id)).toEqual([member.userId, moderator.userId]);
		expect(members[0]).toMatchObject({user: {id: member.userId}, removable: true});
		expect(members[0]!.user).not.toHaveProperty('email');
		const left = Date.parse(members[0]!.until) - Date.now();
		expect(left).toBeGreaterThan(59 * MINUTE);
		expect(left).toBeLessThanOrEqual(60 * MINUTE);
	});

	test('a moderator ends the timeout, and the audit log tells who did it', async () => {
		await giveRole(moderator, Permissions.MODERATE_MEMBERS);
		await timeOut();
		expect((await list(moderator.token)).members[0]).toMatchObject({user_id: member.userId, removable: true});
		expect(await setTimeoutOf(null, moderator.token)).toBe(200);
		expect(await list(moderator.token)).toMatchObject({total: 0, members: []});
		expect(
			(await getGuildRepository().getMember(guild(), idOf(member)))?.communicationDisabledUntil ?? null,
		).toBeNull();
		const entry = (await getGuildRepository().listAuditLogs({guildId: guild(), limit: 50})).find(
			(log) => log.actionType === AuditLogActionType.MEMBER_UPDATE && log.userId === idOf(moderator),
		);
		expect(entry).toMatchObject({targetId: member.userId});
		const change = (entry!.changes as unknown as Array<{key: string; old_value?: unknown; new_value?: unknown}>).find(
			({key}) => key === 'communication_disabled_until',
		);
		expect(change?.old_value).toEqual(expect.any(String));
		expect(change?.new_value ?? null).toBeNull();
	});

	test('shows the end as it is now, and drops who left', async () => {
		await timeOut();
		const until = new Date(Date.now() + 300 * MINUTE).toISOString();
		expect(await setTimeoutOf(until, owner.token)).toBe(200);
		expect((await list()).members[0]!.until).toBe(until);
		await getGuildRepository().deleteMember(guild(), idOf(member));
		expect(await list()).toMatchObject({total: 0, members: []});
	});

	test('needs the permission to time out members, and shows no button for members above', async () => {
		await timeOut();
		expect(await statusOf(moderator.token)).toBe(403);
		await giveRole(moderator, Permissions.MANAGE_GUILD);
		expect(await statusOf(moderator.token)).toBe(403);
		await giveRole(moderator, Permissions.MODERATE_MEMBERS);
		expect((await list(moderator.token)).members[0]).toMatchObject({removable: true});
		// The same roles: not below the moderator any more.
		for (const role of (await getGuildRepository().getMember(guild(), idOf(moderator)))!.roleIds) {
			await addMemberRole(harness, owner.token, guildId, member.userId, role.toString());
		}
		const [entry] = (await list(moderator.token)).members;
		expect(entry).toBeDefined();
		// The list and the member update of upstream agree.
		expect(entry!.removable).toBe(false);
		expect(await setTimeoutOf(null, moderator.token)).toBe(403);
		await timeOut(moderator);
		const own = (await list(moderator.token)).members.find(({user_id}) => user_id === moderator.userId);
		expect(own).toMatchObject({removable: false});
		expect(await setTimeoutOf(null, moderator.token, moderator)).toBe(403);
		await giveRole(member, Permissions.ADMINISTRATOR);
		await setSoverixWordFilterSwitch(false);
		expect(await statusOf(owner.token)).toBe(403);
	});

	test('has pages, and skips the ones that are over', async () => {
		const kv = getKVClient();
		const key = `svx:wf:timedout:${guildId}`;
		// These are in the list, but no such member is timed out.
		for (let index = 0; index < 12; index++)
			await kv.zadd(key, Date.now() + (index + 1) * MINUTE, String(1000 + index));
		await timeOut();
		expect(await list()).toMatchObject({total: 1, page: 1, pages: 1, members: [{user_id: member.userId}]});
		expect(await kv.zcard(key)).toBe(1);
		expect(await list(owner.token, 9)).toMatchObject({page: 1, pages: 1});
		expect(await kv.ttl(key)).toBeGreaterThan(0);
	});

	test('a timeout works even when it cannot be listed', async () => {
		vi.spyOn(getKVClient(), 'zadd').mockRejectedValue(new Error('valkey'));
		expect(await timeOut()).toBe('applied');
	});
});
