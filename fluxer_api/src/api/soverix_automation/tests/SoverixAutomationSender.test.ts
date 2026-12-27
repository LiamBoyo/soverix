// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createUserID, type UserID} from '@app/api/BrandedTypes';
import {createTestBotAccount} from '@app/api/bot/tests/BotTestUtils';
import {createTestChannelService} from '@app/api/channel/tests/CrosspostTestUtils';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import {recordGuildDeletions} from '@app/api/guild/tests/GuildDeletionTestUtils';
import {ensureSessionStarted} from '@app/api/message/tests/MessageTestUtils';
import {phraseBlocklistCache} from '@app/api/middleware/PhraseBlocklistCache';
import {getSnowflakeService} from '@app/api/middleware/ServiceRegistry';
import {getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {sendSoverixDm} from '@app/api/soverix_automation/SoverixAutomationDm';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {
	getSoverixSenderState,
	resolveSoverixSenderId,
	setSoverixSender,
} from '@app/api/soverix_automation/SoverixAutomationSenderAccount';
import {createSystemBot} from '@app/api/soverix_automation/tests/SoverixSenderTestUtils';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {createBuilder, createBuilderWithoutAuth} from '@app/api/test/TestRequestBuilder';
import {UserChannelService} from '@app/api/user/services/UserChannelService';
import {clearWorkerDependencies, setWorkerDependencies} from '@app/api/worker/WorkerContext';
import {initializeWorkerDependencies, type WorkerDependencies} from '@app/api/worker/WorkerDependencies';
import {APIErrorCodes} from '@fluxer/constants/src/ApiErrorCodes';
import {RelationshipTypes, UserFlags} from '@fluxer/constants/src/UserConstants';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

interface DmChannel {
	id: string;
	recipients: Array<{id: string}>;
}

describe('the sender of the Soverix automation', () => {
	let harness: ApiTestHarness;
	let member: TestAccount;
	let bot: Awaited<ReturnType<typeof createSystemBot>>;
	let deps: WorkerDependencies;

	const patch = (row: Parameters<ReturnType<typeof getUserRepository>['patchUpsert']>[1], id: UserID = bot.id) =>
		getUserRepository().patchUpsert(id, row);
	const memberId = () => createUserID(BigInt(member.userId));
	const sendDm = (content = 'Figyelmeztetés') =>
		sendSoverixDm(
			{
				channelService: createTestChannelService(),
				userChannelService: new UserChannelService(
					deps.userRepository,
					deps.channelService,
					deps.channelRepository,
					deps.gatewayService,
					deps.snowflakeService,
					deps.userPermissionUtils,
					deps.limitConfigService,
				),
				userCacheService: deps.userCacheService,
				userRepository: deps.userRepository,
				readStateService: deps.readStateService,
			},
			memberId(),
			content,
		);
	const dmWith = async (id: UserID) =>
		(await createBuilder<Array<DmChannel>>(harness, member.token).get('/users/@me/channels').execute()).find(
			({recipients}) => recipients.some((recipient) => recipient.id === id.toString()),
		);
	const messagesFrom = async (id: UserID) => {
		const dm = await dmWith(id);
		if (!dm) return [];
		return await createBuilder<Array<{content: string; author: {id: string; system?: boolean}}>>(harness, member.token)
			.get(`/channels/${dm.id}/messages`)
			.execute();
	};
	const config = async () =>
		(
			await createBuilder<{sender: {id: string; name: string} | null}>(harness, member.token)
				.get('/soverix/automation/config')
				.execute()
		).sender;

	beforeEach(async () => {
		harness = await createApiTestHarness();
		recordGuildDeletions();
		member = await createTestAccount(harness);
		await ensureSessionStarted(harness, member.token);
		bot = await createSystemBot(harness);
		deps = await initializeWorkerDependencies(getSnowflakeService());
		setWorkerDependencies(deps);
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		clearWorkerDependencies();
		phraseBlocklistCache.resetForTesting();
		await harness?.shutdown();
	});

	test('is the system account until staff chooses one', async () => {
		expect(await resolveSoverixSenderId()).toBe(SYSTEM_USER_ID);
		expect([await config(), await getSoverixSenderState()]).toEqual([null, null]);
		await setSoverixSender(bot.id);
		expect(await resolveSoverixSenderId()).toBe(bot.id);
		expect(await config()).toEqual({id: bot.botUserId, name: expect.any(String)});
		await setSoverixSender(null);
		expect(await resolveSoverixSenderId()).toBe(SYSTEM_USER_ID);
		expect(await config()).toBeNull();
	});

	test('only a bot with system status can be chosen', async () => {
		const plainBot = await createTestBotAccount(harness);
		for (const [id, problem] of [
			[createUserID(BigInt(plainBot.botUserId)), 'not_system'],
			[memberId(), 'not_system'],
			[createUserID(123n), 'missing'],
			[SYSTEM_USER_ID, 'missing'],
		] as const) {
			await expect(setSoverixSender(id)).rejects.toMatchObject({data: {problem}});
		}
		// Not a bot of an application: it has a password, so somebody could log in.
		await patch({bot: true, system: true}, memberId());
		await expect(setSoverixSender(memberId())).rejects.toMatchObject({data: {problem: 'missing'}});
		expect(await automation.getSenderId()).toBeNull();
		// The refused bots keep their tokens.
		await createBuilder(harness, `Bot ${plainBot.botToken}`).get('/users/@me').expect(200).execute();
	});

	test.each([
		['a deleted account', {flags: UserFlags.DELETED}, 'deleted'],
		['a disabled account', {flags: UserFlags.DISABLED}, 'disabled'],
		['a hidden account', {content_hidden_since: new Date()}, 'disabled'],
		['an account without system status', {system: false}, 'not_system'],
	] as const)(
		'%s does not write, the system account does, and the Admin Panel says so',
		async (_name, row, problem) => {
			await setSoverixSender(bot.id);
			await patch(row);
			expect(await resolveSoverixSenderId()).toBe(SYSTEM_USER_ID);
			expect(await config()).toBeNull();
			expect(await getSoverixSenderState()).toMatchObject({id: bot.botUserId, problem});
			expect(await sendDm()).toBe(true);
			expect(await messagesFrom(SYSTEM_USER_ID)).toHaveLength(1);
			expect(await messagesFrom(bot.id)).toEqual([]);
		},
	);

	test('a deleted application and a failed lookup leave the system account', async () => {
		await setSoverixSender(bot.id);
		vi.spyOn(automation, 'getSenderId').mockRejectedValueOnce(new Error('broken'));
		expect(await resolveSoverixSenderId()).toBe(SYSTEM_USER_ID);
		await createBuilder(harness, bot.ownerToken)
			.delete(`/oauth2/applications/${bot.appId}`)
			.body({password: bot.ownerPassword})
			.expect(204)
			.execute();
		expect(await resolveSoverixSenderId()).toBe(SYSTEM_USER_ID);
		expect(await getSoverixSenderState()).toMatchObject({problem: 'deleted', has_token: false});
	});

	test('choosing it revokes the token, and a new token is reported', async () => {
		const me = (token: string, status: number) =>
			createBuilderWithoutAuth(harness)
				.get('/users/@me')
				.header('Authorization', `Bot ${token}`)
				.expect(status)
				.execute();
		await me(bot.botToken, 200);
		await setSoverixSender(bot.id);
		await me(bot.botToken, 401);
		expect(await getSoverixSenderState()).toMatchObject({problem: null, has_token: false});
		const {token} = await createBuilder<{token: string}>(harness, bot.ownerToken)
			.post(`/oauth2/applications/${bot.appId}/bot/reset-token`)
			.body({password: bot.ownerPassword})
			.execute();
		await me(token, 200);
		expect(await getSoverixSenderState()).toMatchObject({has_token: true});
		await setSoverixSender(bot.id);
		await me(token, 401);
	});

	test('its message arrives whatever the privacy settings, the phrase bans and the filters say, and counts as unread', async () => {
		await setSoverixSender(bot.id);
		await createBuilder(harness, member.token)
			.patch('/users/@me/settings')
			.body({default_guilds_restricted: true, bot_default_guilds_restricted: true})
			.execute();
		phraseBlocklistCache.add('figyelmeztetés');
		const counted = vi.spyOn(deps.readStateService, 'bulkIncrementMentionCounts');
		expect(await sendDm()).toBe(true);
		const messages = await messagesFrom(bot.id);
		expect(messages).toMatchObject([{content: 'Figyelmeztetés', author: {id: bot.botUserId, system: true}}]);
		expect(counted).toHaveBeenCalledWith([expect.objectContaining({userId: memberId()})]);
		expect(await sendDm('Második')).toBe(true);
		expect(await messagesFrom(bot.id)).toHaveLength(2);
	});

	test('nobody can answer it, not even with a community in common', async () => {
		await setSoverixSender(bot.id);
		await sendDm();
		const dm = await dmWith(bot.id);
		const answer = () =>
			createBuilder(harness, member.token).post(`/channels/${dm!.id}/messages`).body({content: 'szia'}).executeRaw();
		expect((await answer()).text).toContain(APIErrorCodes.CANNOT_SEND_MESSAGES_TO_USER);
		vi.spyOn(getUserRepository(), 'getRelationship').mockImplementation(async (_source, _target, type) =>
			type === RelationshipTypes.FRIEND ? ({} as never) : null,
		);
		expect((await answer()).text).toContain(APIErrorCodes.CANNOT_SEND_MESSAGES_TO_USER);
		// The refusal is about the sender, and not about every system account.
		await setSoverixSender(null);
		expect((await answer()).response.status).toBe(200);
	});

	test('it cannot be blocked, and a block from before goes around it', async () => {
		const block = () =>
			createBuilder(harness, member.token)
				.put(`/users/@me/relationships/${bot.botUserId}`)
				.body({type: RelationshipTypes.BLOCKED})
				.executeRaw();
		await setSoverixSender(bot.id);
		expect((await block()).response.status).toBeGreaterThanOrEqual(400);
		await patch({system: false});
		expect((await block()).response.status).toBeLessThan(300);
		await patch({system: true});
		expect(await sendDm()).toBe(true);
		expect(await messagesFrom(bot.id)).toEqual([]);
		expect(await messagesFrom(SYSTEM_USER_ID)).toHaveLength(1);
	});
});
