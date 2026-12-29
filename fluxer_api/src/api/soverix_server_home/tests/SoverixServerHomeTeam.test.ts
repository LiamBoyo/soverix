// SPDX-License-Identifier: AGPL-3.0-or-later

import type {TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createTestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createGuildID, createUserID, type UserID} from '@app/api/BrandedTypes';
import {createTestBotAccount} from '@app/api/bot/tests/BotTestUtils';
import {recordGuildDeletions} from '@app/api/guild/tests/GuildDeletionTestUtils';
import {
	acceptInvite,
	createChannelInvite,
	createRole,
	leaveGuild,
	setupTestGuildWithMembers,
} from '@app/api/guild/tests/GuildTestUtils';
import {ensureSessionStarted} from '@app/api/message/tests/MessageTestUtils';
import {phraseBlocklistCache} from '@app/api/middleware/PhraseBlocklistCache';
import {profileSubstringBlocklistCache} from '@app/api/middleware/ProfileSubstringBlocklistCache';
import {getKVClient, getSnowflakeService} from '@app/api/middleware/ServiceRegistry';
import {getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {SOVERIX_SENDERS, useSoverixSender} from '@app/api/soverix_automation/tests/SoverixSenderTestUtils';
import {MemorySoverixLevelHotStore, setSoverixLevelHotStore} from '@app/api/soverix_levels/SoverixLevelHotStore';
import {collectSoverixUserData} from '@app/api/soverix_levels/SoverixUserDataExport';
import {mapSoverixHomeTeam} from '@app/api/soverix_server_home/SoverixServerHomeBlocks';
import {soverixServerHomeRepository as homes} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import {
	runSoverixHomeTeamNotice,
	type SoverixHomeTeamNoticePayload,
	soverixHomeTeamNoticeTask,
} from '@app/api/soverix_server_home/SoverixServerHomeTeamNotice';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import type {RecordingWorkerService} from '@app/api/test/RecordingWorkerService';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {setPendingDeletionAt} from '@app/api/user/tests/UserTestUtils';
import {clearWorkerDependencies, setWorkerDependencies} from '@app/api/worker/WorkerContext';
import {initializeWorkerDependencies} from '@app/api/worker/WorkerDependencies';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {UserFlags} from '@fluxer/constants/src/UserConstants';
import type {
	SoverixHomePrivacyResponse,
	SoverixHomeResponse,
	SoverixHomeSettingsResponse,
	SoverixHomeUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';
import type {WorkerTaskHelpers} from '@pkgs/worker/src/contracts/WorkerTask';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

type TeamRequest = Array<{entry_id: string | null; user_id: string | null; title: string}>;

describe('The team of a server home', () => {
	let harness: ApiTestHarness;
	let worker: RecordingWorkerService;
	let owner: TestAccount;
	let anna: TestAccount;
	let bela: TestAccount;
	let guildId: string;
	let channelId: string;

	const gid = () => createGuildID(BigInt(guildId));
	const uid = ({userId}: TestAccount) => createUserID(BigInt(userId));
	const add = (account: TestAccount, title = 'Helper') => ({entry_id: null, user_id: account.userId, title});
	const keep = (entry: {entry_id: string; title: string}, title = entry.title) => ({
		entry_id: entry.entry_id,
		user_id: null,
		title,
	});
	const put = (body: SoverixHomeUpdateBody, account = owner) =>
		createBuilder(harness, account.token).put(`/guilds/${guildId}/soverix-home/settings`).body(body).executeRaw();
	const save = async (team: TeamRequest | undefined, enabled = true) => {
		const {response, json} = await put({enabled: true, blocks: [{type: 'team', enabled, team}]});
		expect(response.status).toBe(200);
		return teamOf(json as SoverixHomeSettingsResponse);
	};
	const refused = async (team: TeamRequest, code: string) => {
		const {response, text} = await put({blocks: [{type: 'team', enabled: true, team}]});
		expect(response.status).toBeGreaterThanOrEqual(400);
		expect(text).toContain(code);
	};
	const teamOf = ({blocks}: SoverixHomeSettingsResponse | SoverixHomeResponse) =>
		blocks.find(({type}) => type === 'team')?.team ?? [];
	const settings = () =>
		createBuilder<SoverixHomeSettingsResponse>(harness, owner.token)
			.get(`/guilds/${guildId}/soverix-home/settings`)
			.execute();
	const home = (account = bela) =>
		createBuilder<SoverixHomeResponse>(harness, account.token).get(`/guilds/${guildId}/soverix-home`).execute();
	const seen = async (account?: TestAccount) =>
		teamOf(await home(account)).map(({title, member}) => [member!.user.id, title]);
	const appear = (account: TestAccount, shown: boolean) =>
		createBuilder<SoverixHomePrivacyResponse>(harness, account.token)
			.patch('/users/@me/soverix-home')
			.body({shown})
			.execute();
	const privacy = (account: TestAccount) =>
		createBuilder<SoverixHomePrivacyResponse>(harness, account.token).get('/users/@me/soverix-home').execute();
	const leaveTeam = (account: TestAccount) =>
		createBuilder<SoverixHomeResponse>(harness, account.token)
			.delete(`/guilds/${guildId}/soverix-home/team/@me`)
			.executeRaw();
	const allow = (account: TestAccount) =>
		createBuilder<SoverixHomePrivacyResponse>(harness, account.token)
			.delete(`/users/@me/soverix-home/left-teams/${guildId}`)
			.execute();
	const rejoin = async (account: TestAccount) =>
		acceptInvite(harness, account.token, (await createChannelInvite(harness, owner.token, channelId)).code);
	const jobs = () =>
		worker.byTask('soverixHomeTeamNotice').map(({payload}) => payload as never as SoverixHomeTeamNoticePayload);

	beforeEach(async () => {
		harness = await createApiTestHarness();
		worker = recordGuildDeletions();
		setSoverixLevelHotStore(new MemorySoverixLevelHotStore());
		await homes.setEnabled(true);
		const setup = await setupTestGuildWithMembers(harness, 2);
		owner = setup.owner;
		[anna, bela] = setup.members as [TestAccount, TestAccount];
		guildId = setup.guild.id;
		channelId = setup.guild.system_channel_id!;
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		setSoverixLevelHotStore(null);
		await harness?.shutdown();
	});

	test('is off on a new page, and not there while it is empty', async () => {
		const {blocks} = await settings();
		expect(blocks.filter(({enabled}) => !enabled).map(({type}) => type)).toContain('team');
		await save([]);
		expect((await home()).blocks.map(({type}) => type)).not.toContain('team');
	});

	test('shows the members in their order with their titles, whatever the base role is', async () => {
		const role = await createRole(harness, owner.token, guildId, {name: 'Verified', permissions: '0'});
		await put({base_role_id: role.id});
		const [first, second] = await save([add(anna, 'Founder'), add(bela)]);
		expect(await seen()).toEqual([
			[anna.userId, 'Founder'],
			[bela.userId, 'Helper'],
		]);
		await save([keep(second!, 'Moderator'), keep(first!)]);
		expect(await seen()).toEqual([
			[bela.userId, 'Moderator'],
			[anna.userId, 'Founder'],
		]);
		// Saving something else, or from an older client, keeps the team.
		await save(undefined);
		expect(await seen()).toHaveLength(2);
	});

	test('takes at most twelve, once each, and only real members', async () => {
		await refused(
			Array.from({length: 13}, () => add(anna)),
			'INVALID_FORM_BODY',
		);
		await refused([add(anna, 'x'.repeat(41))], 'INVALID_FORM_BODY');
		await refused([add(anna, '  ')], 'INVALID_FORM_BODY');
		await refused([add(anna), add(anna)], 'SOVERIX_HOME_TEAM_MEMBER_UNAVAILABLE');
		await refused([add(await createTestAccount(harness))], 'SOVERIX_HOME_TEAM_MEMBER_UNAVAILABLE');
		const bot = await createTestBotAccount(harness);
		await refused([{...add(anna), user_id: bot.botUserId}], 'SOVERIX_HOME_TEAM_MEMBER_UNAVAILABLE');
		expect(await seen()).toEqual([]);
	});

	test('hides whoever turned it off, and does not tell the managers who or why', async () => {
		await save([add(anna), add(bela)]);
		await appear(anna, false);
		expect(await seen()).toEqual([[bela.userId, 'Helper']]);
		const response = await settings();
		expect(teamOf(response)[0]).toEqual({entry_id: expect.any(String), title: 'Helper', member: null});
		expect(JSON.stringify(response)).not.toContain(anna.userId);
		await refused([add(anna)], 'SOVERIX_HOME_TEAM_MEMBER_UNAVAILABLE');
		await appear(anna, true);
		expect(await seen()).toHaveLength(2);
	});

	test('forgets who leaves the community: coming back does not bring the title back', async () => {
		await save([add(anna, 'Moderator')]);
		await leaveGuild(harness, anna.token, guildId);
		expect(teamOf(await settings())).toEqual([{entry_id: expect.any(String), title: 'Moderator', member: null}]);
		expect((await homes.get(gid()))!.blocks).not.toContain(anna.userId);
		await rejoin(anna);
		expect(await seen()).toEqual([]);
		await save([add(anna, 'Moderator')]);
		expect(await seen()).toEqual([[anna.userId, 'Moderator']]);
	});

	test('does not take an entry from before a new membership for real', async () => {
		await save([add(anna)]);
		await homes.upsert(mapSoverixHomeTeam((await homes.get(gid()))!, (member) => ({...member, added_at: 1})));
		expect(await seen()).toEqual([]);
	});

	describe('leaving the team', () => {
		test('needs the consent of the member to be added again, also after leaving the community', async () => {
			await save([add(anna), add(bela)]);
			expect((await privacy(anna)).left_teams).toEqual([]);
			const {response, json} = await leaveTeam(anna);
			expect(response.status).toBe(200);
			expect(teamOf(json as SoverixHomeResponse)).toHaveLength(1);
			expect(await seen()).toEqual([[bela.userId, 'Helper']]);
			expect((await privacy(anna)).left_teams).toEqual([{guild_id: guildId, name: expect.any(String)}]);
			expect((await privacy(bela)).left_teams).toEqual([]);
			await refused([add(anna)], 'SOVERIX_HOME_TEAM_MEMBER_UNAVAILABLE');
			await leaveGuild(harness, anna.token, guildId);
			expect((await privacy(anna)).left_teams).toHaveLength(1);
			await rejoin(anna);
			await refused([add(anna)], 'SOVERIX_HOME_TEAM_MEMBER_UNAVAILABLE');
			expect((await allow(anna)).left_teams).toEqual([]);
			await save([add(anna)]);
			expect(await seen()).toEqual([[anna.userId, 'Helper']]);
		});

		test('is only for who is in it, and leaves nothing in the audit log', async () => {
			expect((await leaveTeam(anna)).response.status).toBe(404);
			expect((await privacy(anna)).left_teams).toEqual([]);
			await save([add(anna)]);
			const log = async () =>
				JSON.stringify(await createBuilder(harness, owner.token).get(`/guilds/${guildId}/audit-logs`).execute());
			const before = await log();
			await leaveTeam(anna);
			expect(await log()).toBe(before);
		});

		test('goes with the account, together with the entry', async () => {
			await save([add(anna), add(bela)]);
			await leaveTeam(anna);
			for (const account of [anna, bela]) {
				await setPendingDeletionAt(harness, account.userId, new Date(Date.now() - 60_000));
				await createBuilder(harness, '').post(`/test/worker/process-pending-deletion/${account.userId}`).execute();
			}
			expect(await homes.listLeftTeams(uid(anna))).toEqual([]);
			expect((await homes.get(gid()))!.blocks).not.toContain(bela.userId);
		});
	});

	describe('titles', () => {
		test.each(['Sovi', 'Official Sovi'])('refuses %s in the community of an ordinary owner', async (title) => {
			await refused([add(anna, title)], 'SOVERIX_HOME_TITLE_RESERVED');
			const [entry] = await save([add(anna)]);
			await refused([keep(entry!, title)], 'SOVERIX_HOME_TITLE_RESERVED');
		});

		test('checks the list of the instance, and only the owner of the community counts for the exception', async () => {
			profileSubstringBlocklistCache.add('global_name', 'soverix staff');
			const staff = (account: TestAccount, flags: bigint) =>
				createBuilder(harness, '')
					.patch(`/test/users/${account.userId}/flags`)
					.body({flags: flags.toString()})
					.expect(200)
					.execute();
			await staff(anna, UserFlags.STAFF);
			await refused([add(anna, 'Soverix Staff')], 'SOVERIX_HOME_TITLE_RESERVED');
			await staff(owner, UserFlags.STAFF);
			const [entry] = await save([add(anna, 'Soverix Staff')]);
			// A saved title stays, like the saved names of webhooks.
			await staff(owner, 0n);
			await save([keep(entry!), add(bela, 'Moderator')]);
			expect(await seen()).toHaveLength(2);
		});

		test('runs through the phrase bans, also later', async () => {
			await save([add(anna, 'Forbidden later'), add(bela)]);
			phraseBlocklistCache.add('forbidden');
			await refused([add(anna, 'Forbidden')], 'CONTENT_BLOCKED');
			expect(await seen()).toEqual([[bela.userId, 'Helper']]);
			expect((await settings()).warnings).toContainEqual({code: 'content_blocked', type: 'team'});
		});
	});

	describe('notice', () => {
		const sendDm = vi.fn(async (_userId: UserID, _content: string) => true);
		beforeEach(() => {
			sendDm.mockReset().mockResolvedValue(true);
		});

		test('goes out once, when the member becomes visible', async () => {
			const [entry] = await save([add(anna)], false);
			expect(jobs()).toEqual([]);
			await save([keep(entry!)]);
			expect(jobs()).toEqual([{guild_id: guildId, user_id: anna.userId}]);
			await save([keep(entry!, 'Another title')]);
			expect(jobs()).toHaveLength(1);
			expect(await runSoverixHomeTeamNotice(sendDm, jobs()[0]!)).toBe(true);
			expect(sendDm.mock.calls[0]![0]).toBe(uid(anna));
			expect(sendDm.mock.calls[0]![1]).toContain('Leave the team');
		});

		test('is not sent to whoever adds themselves', async () => {
			await save([add(owner)]);
			expect(jobs()).toEqual([]);
		});

		test('waits for who turned home pages off, and comes when they turn them on', async () => {
			await save([add(anna)], false);
			await appear(anna, false);
			await save(undefined);
			expect(jobs()).toEqual([]);
			await appear(anna, true);
			expect(jobs()).toHaveLength(1);
			await appear(anna, true);
			expect(jobs()).toHaveLength(1);
		});

		test('is not sent when the member is out again, and once a day at most', async () => {
			await save([add(anna)]);
			await save([]);
			expect(await runSoverixHomeTeamNotice(sendDm, jobs()[0]!)).toBe(false);
			await save([add(anna)]);
			expect(await runSoverixHomeTeamNotice(sendDm, jobs()[0]!)).toBe(true);
			expect(await runSoverixHomeTeamNotice(sendDm, jobs()[0]!)).toBe(false);
			expect(sendDm).toHaveBeenCalledTimes(1);
		});

		test('is tried again when it could not be sent', async () => {
			await save([add(anna)]);
			sendDm.mockResolvedValueOnce(false);
			await expect(runSoverixHomeTeamNotice(sendDm, jobs()[0]!)).rejects.toThrow();
			expect(await getKVClient().get(`svx:home:team-notice:${guildId}:${anna.userId}`)).toBeNull();
			expect(await runSoverixHomeTeamNotice(sendDm, jobs()[0]!)).toBe(true);
		});

		test.each(SOVERIX_SENDERS)('arrives as a message of %s, in the language of the member', async (sender) => {
			const senderId = await useSoverixSender(harness, sender);
			await ensureSessionStarted(harness, anna.token);
			await getUserRepository().patchUpsert(uid(anna), {locale: 'hu'});
			await save([add(anna)]);
			setWorkerDependencies(await initializeWorkerDependencies(getSnowflakeService()));
			try {
				await soverixHomeTeamNoticeTask({...jobs()[0]!}, {} as WorkerTaskHelpers);
			} finally {
				clearWorkerDependencies();
			}
			const channels = await createBuilder<Array<{id: string; recipients: Array<{id: string}>}>>(harness, anna.token)
				.get('/users/@me/channels')
				.execute();
			const dm = channels.find(({recipients}) => recipients.some(({id}) => id === senderId.toString()));
			const messages = await createBuilder<Array<{content: string}>>(harness, anna.token)
				.get(`/channels/${dm!.id}/messages`)
				.execute();
			expect(messages).toHaveLength(1);
			expect(messages[0]!.content).toContain('„Levétel a csapatból”');
		});
	});

	test('tells the audit log that the team changed, but not how', async () => {
		await save([add(anna, 'Secret title')]);
		const log = JSON.stringify(
			await createBuilder(harness, owner.token).get(`/guilds/${guildId}/audit-logs`).execute(),
		);
		expect(log).toContain('soverix_home_team');
		expect(log).not.toContain('Secret title');
	});

	test('is for managers only', async () => {
		const body: SoverixHomeUpdateBody = {blocks: [{type: 'team', enabled: true, team: [add(anna)]}]};
		expect((await put(body, anna)).response.status).toBe(403);
		const role = await createRole(harness, owner.token, guildId, {
			name: 'Manager',
			permissions: Permissions.MANAGE_GUILD.toString(),
		});
		await createBuilder(harness, owner.token)
			.put(`/guilds/${guildId}/members/${anna.userId}/roles/${role.id}`)
			.expect(204)
			.execute();
		expect((await put(body, anna)).response.status).toBe(200);
	});

	test('is part of the data export', async () => {
		await save([add(anna, 'Founder'), add(bela)]);
		await leaveTeam(bela);
		const exported = async (account: TestAccount) =>
			(await collectSoverixUserData(uid(account))).find(({name}) => name === 'soverix/server_home.json')?.data;
		expect(await exported(anna)).toMatchObject({shown: true, teams: [{guild_id: guildId, title: 'Founder'}]});
		expect(await exported(bela)).toMatchObject({teams: [], left_teams: [{guild_id: guildId}]});
		expect(await exported(owner)).toBeUndefined();
	});
});
