// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createChannelID, createGuildID, createRoleID, createUserID} from '@app/api/BrandedTypes';
import {getConfig} from '@app/api/Config';
import {setGuildFeatures} from '@app/api/channel/tests/AnnouncementTestUtils';
import {createDmChannel, createFriendship, createPermissionOverwrite} from '@app/api/channel/tests/ChannelTestUtils';
import {createTestGuildStack} from '@app/api/channel/tests/CrosspostTestUtils';
import {threadsRequest} from '@app/api/channel/tests/ThreadTestUtils';
import {getPngDataUrl} from '@app/api/emoji/tests/EmojiTestUtils';
import {
	acceptInvite,
	createChannel,
	createChannelInvite,
	createRole,
	getMember,
	leaveGuild,
	setupTestGuildWithMembers,
	updateGuild,
} from '@app/api/guild/tests/GuildTestUtils';
import {sendMessage} from '@app/api/message/tests/MessageTestUtils';
import {phraseBlocklistCache} from '@app/api/middleware/PhraseBlocklistCache';
import {createRequestCache} from '@app/api/middleware/RequestCacheMiddleware';
import {
	getAssetDeletionQueue,
	getChannelRepository,
	getGuildRepository,
	getInstanceConfigRepository,
	getUserRepository,
} from '@app/api/middleware/ServiceSingletons';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {soverixAutoRoleRepository as autoRoles} from '@app/api/soverix_automation/SoverixAutoRoleRepository';
import {runSoverixAutoRoleTick} from '@app/api/soverix_automation/SoverixAutoRoleWorker';
import {collectSoverixUserData} from '@app/api/soverix_levels/SoverixUserDataExport';
import {soverixOnboardingCache} from '@app/api/soverix_onboarding/SoverixOnboardingCache';
import {isSoverixRulesPending} from '@app/api/soverix_onboarding/SoverixOnboardingGate';
import {
	deleteSoverixOnboardingData,
	onSoverixOnboardingGuildDeleted,
} from '@app/api/soverix_onboarding/SoverixOnboardingHooks';
import {soverixOnboardingRepository as onboarding} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';
import {hasSoverixOnboardingWork, runSoverixOnboardingTick} from '@app/api/soverix_onboarding/SoverixOnboardingWorker';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {createTestWorkerHelpers} from '@app/api/test/SyncTaskWorkerService';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {VoiceService} from '@app/api/voice/VoiceService';
import {ChannelTypes, Permissions} from '@fluxer/constants/src/ChannelConstants';
import {GuildFeatures, GuildVerificationLevel} from '@fluxer/constants/src/GuildConstants';
import type {
	SoverixOnboardingListResponse,
	SoverixOnboardingResponse,
	SoverixOnboardingRoleResponse,
	SoverixOnboardingSettingsResponse,
	SoverixOnboardingState,
	SoverixOnboardingUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const RULES = {type: 'rules' as const, enabled: true, rules: [{title: 'Be kind', text: 'Always.'}]};
const INTRO = {type: 'intro' as const, enabled: true, title: 'Hello', text: 'This is us.'};

describe('Soverix onboarding', () => {
	const presignedUploads = getConfig().presignedAttachmentUploadsEnabled;
	let harness: ApiTestHarness;
	let owner: TestAccount;
	let old: TestAccount;
	let guildId: string;
	let chatId: string;
	let invite: string;

	const gid = () => createGuildID(BigInt(guildId));
	const uid = ({userId}: TestAccount) => createUserID(BigInt(userId));
	const base = () => `/guilds/${guildId}/soverix-onboarding`;
	const save = (body: SoverixOnboardingUpdateBody, account = owner) =>
		createBuilder(harness, account.token).put(`${base()}/settings`).body(body).executeRaw();
	const saved = async (body: SoverixOnboardingUpdateBody) => {
		const {response, json, text} = await save(body);
		expect(response.status, text).toBe(200);
		return json as SoverixOnboardingSettingsResponse;
	};
	const refused = async (body: SoverixOnboardingUpdateBody, code: string) => {
		const {response, text} = await save(body);
		expect(response.status).toBeGreaterThanOrEqual(400);
		expect(text).toContain(code);
	};
	const view = (account: TestAccount) =>
		createBuilder<SoverixOnboardingResponse>(harness, account.token).get(base()).execute();
	const stateOf = async (account: TestAccount) => (await view(account)).state;
	const act = (account: TestAccount, action: 'accept' | 'finish', body: unknown = null) =>
		createBuilder<{state: SoverixOnboardingState}>(harness, account.token)
			.post(`${base()}/@me/${action}`)
			.body(body)
			.executeRaw();
	const accept = async (account: TestAccount, version = 1) => {
		const {response, text} = await act(account, 'accept', {version});
		expect(response.status, text).toBe(200);
	};
	const join = async (account?: TestAccount) => {
		const joining = account ?? (await createTestAccount(harness));
		await acceptInvite(harness, joining.token, invite);
		return joining;
	};
	const post = (account: TestAccount, channelId = chatId) =>
		createBuilder(harness, account.token).post(`/channels/${channelId}/messages`).body({content: 'hi'}).executeRaw();
	const codeOf = async (result: Promise<{json: unknown}>) => ((await result).json as {code?: string}).code;
	const pass = (time: number) => vi.setSystemTime(Date.now() + time);
	const deps = () => ({
		guildService: createTestGuildStack().guildService,
		logger: createTestWorkerHelpers().logger,
	});
	const tick = async (time = 5000) => {
		pass(time);
		return await runSoverixOnboardingTick(deps());
	};
	const queued = async () =>
		(await automation.listQueue(gid(), 100)).map(({kind, user_id}) => [kind, user_id.toString()]);
	const rolesOf = async ({userId}: TestAccount) => (await getMember(harness, owner.token, guildId, userId)).roles;

	beforeEach(async () => {
		harness = await createApiTestHarness();
		vi.useFakeTimers({toFake: ['Date'], now: Date.now()});
		await onboarding.setEnabled(true);
		const setup = await setupTestGuildWithMembers(harness, 1);
		owner = setup.owner;
		old = setup.members[0]!;
		guildId = setup.guild.id;
		chatId = (await createChannel(harness, owner.token, guildId, 'chat')).id;
		invite = (await createChannelInvite(harness, owner.token, chatId)).code;
	});
	afterEach(async () => {
		getConfig().presignedAttachmentUploadsEnabled = presignedUploads;
		vi.useRealTimers();
		phraseBlocklistCache.resetForTesting();
		await harness?.shutdown();
	});

	describe('settings', () => {
		test('refuses everything while the instance has it turned off', async () => {
			await onboarding.setEnabled(false);
			for (const path of [base(), `${base()}/settings`, '/users/@me/soverix-onboarding']) {
				const {response, text} = await createBuilder(harness, owner.token).get(path).executeRaw();
				expect(response.status).toBe(403);
				expect(text).toContain('SOVERIX_ONBOARDING_DISABLED');
			}
			await refused({enabled: true}, 'SOVERIX_ONBOARDING_DISABLED');
		});

		test('is off until the community turns it on, and only managers can', async () => {
			expect(await view(old)).toEqual({enabled: false, sections: [], image: null, rules_version: 0, state: null});
			expect((await save({enabled: true}, old)).response.status).toBe(403);
			expect((await save({enabled: true}, await createTestAccount(harness))).response.status).toBe(404);
			const settings = await saved({enabled: true});
			expect(settings.sections.map(({type, enabled}) => [type, enabled])).toEqual([
				['intro', false],
				['rules', false],
				['roles', false],
				['channels', false],
			]);
		});

		test('keeps the order, and what a request does not mention', async () => {
			await saved({enabled: true, sections: [RULES, INTRO]});
			const after = await saved({sections: [{type: 'channels', enabled: false}]});
			expect(after.sections.map(({type}) => type)).toEqual(['channels', 'rules', 'intro', 'roles']);
			expect(after.sections[1]).toEqual(RULES);
			expect(after.enabled).toBe(true);
			expect((await view(old)).sections.map(({type}) => type)).toEqual(['rules', 'intro']);
		});

		test('takes empty texts', async () => {
			const {sections} = await saved({
				enabled: true,
				sections: [
					{type: 'intro', enabled: true, title: '', text: 'Only a text'},
					{type: 'rules', enabled: true, rules: [{title: 'Only a title', text: ''}]},
				],
			});
			expect(sections[0]).toMatchObject({title: '', text: 'Only a text'});
			expect(sections[1]!.rules).toEqual([{title: 'Only a title', text: ''}]);
			const cleared = await saved({sections: [{type: 'intro', enabled: true, title: '', text: ''}]});
			expect(cleared.sections[0]).toMatchObject({title: '', text: ''});
		});

		test('gives the rules a new version only when they change', async () => {
			expect((await saved({enabled: true, sections: [RULES]})).rules_version).toBe(1);
			expect((await saved({sections: [INTRO, RULES]})).rules_version).toBe(1);
			expect((await saved({sections: [{...RULES, rules: [{title: 'New', text: ''}]}]})).rules_version).toBe(2);
		});

		test('refuses rules without a rule, forbidden words, other links and hidden channels', async () => {
			await refused({enabled: true, sections: [{...RULES, rules: []}]}, 'SOVERIX_ONBOARDING_RULES_EMPTY');
			await refused({sections: [{...INTRO, text: 'http://plain.example'}]}, 'SOVERIX_HOME_LINK_NOT_HTTPS');
			await refused(
				{sections: [{type: 'channels', enabled: true, channels: [{channel_id: '1', text: ''}]}]},
				'SOVERIX_ONBOARDING_CHANNEL_UNAVAILABLE',
			);
			await saved({enabled: true, sections: [INTRO, RULES]});
			for (const phrase of ['be kind', 'this is us']) phraseBlocklistCache.add(phrase);
			await refused({sections: [{...RULES, rules: [{title: 'BE KIND', text: ''}]}]}, 'CONTENT_BLOCKED');
			// Saved before it was forbidden: members do not see it.
			expect((await view(old)).sections).toEqual([{type: 'intro', title: 'Hello', text: ''}]);
			expect((await saved({enabled: true})).warnings).toEqual(
				expect.arrayContaining([
					{code: 'content_blocked', type: 'intro'},
					{code: 'content_blocked', type: 'rules'},
				]),
			);
		});

		test('shows only channels the member can see', async () => {
			const secret = await createChannel(harness, owner.token, guildId, 'secret');
			await createPermissionOverwrite(harness, owner.token, secret.id, guildId, {
				type: 0,
				allow: '0',
				deny: Permissions.VIEW_CHANNEL.toString(),
			});
			const channels = [chatId, secret.id].map((id) => ({channel_id: id, text: 'Look'}));
			const settings = await saved({enabled: true, sections: [{type: 'channels', enabled: true, channels}]});
			expect(settings.warnings).toContainEqual({code: 'channel_hidden', channel_id: secret.id});
			expect((await view(old)).sections).toEqual([{type: 'channels', channels: [channels[0]]}]);
			expect((await view(owner)).sections).toEqual([{type: 'channels', channels}]);
		});

		test('tells the audit log what changed, without the texts', async () => {
			await saved({enabled: true, sections: [INTRO, RULES]});
			const {audit_log_entries: entries} = await createBuilder<{
				audit_log_entries: Array<{changes?: Array<{key: string}>}>;
			}>(harness, owner.token)
				.get(`/guilds/${guildId}/audit-logs`)
				.execute();
			const keys = entries[0]!.changes!.map(({key}) => key).sort();
			expect(keys).toEqual([
				'soverix_onboarding_enabled',
				'soverix_onboarding_intro',
				'soverix_onboarding_rules',
				'soverix_onboarding_sections',
			]);
			expect(JSON.stringify(entries)).not.toContain('Be kind');
		});

		test('stores a picture, and removes the old one', async () => {
			const bytes = Buffer.from(getPngDataUrl().split(',')[1]!, 'base64');
			bytes.writeUInt32BE(1920, 16);
			bytes.writeUInt32BE(480, 20);
			const image = `data:image/png;base64,${bytes.toString('base64')}`;
			const put = () => createBuilder(harness, owner.token).put(`${base()}/image`).body({image}).executeRaw();
			expect((await put()).response.status).toBe(200);
			await saved({enabled: true, sections: [{type: 'intro', enabled: true}]});
			// The picture alone is enough for an introduction.
			expect(await view(old)).toMatchObject({sections: [{type: 'intro'}], image: {hash: expect.any(String)}});
			expect((await put()).response.status).toBe(200);
			const {response} = await createBuilder(harness, owner.token).delete(`${base()}/image`).executeRaw();
			expect(response.status).toBe(200);
			expect((await view(old)).sections).toEqual([]);
			expect((await getAssetDeletionQueue().getBatch(10)).map(({reason}) => reason).sort()).toEqual([
				'soverix_onboarding_image_removed',
				'soverix_onboarding_image_replaced',
			]);
		});
	});

	describe('rules', () => {
		test('hold back only whoever joins after they were turned on', async () => {
			await saved({enabled: true, sections: [RULES]});
			const member = await join();
			expect(await stateOf(member)).toMatchObject({finished: false, rules_pending: true, rules_accepted_at: null});
			expect(await stateOf(old)).toBeNull();
			expect((await post(old)).response.status).toBe(200);
			expect((await post(owner)).response.status).toBe(200);
			expect(await codeOf(post(member))).toBe('SOVERIX_RULES_REQUIRED');
			await accept(member);
			expect(await stateOf(member)).toMatchObject({rules_pending: false, rules_accepted_at: expect.any(String)});
			expect((await post(member)).response.status).toBe(200);
		});

		test('stop every way to write or react, but not reading', async () => {
			getConfig().presignedAttachmentUploadsEnabled = true;
			await saved({enabled: true, sections: [RULES]});
			const message = await sendMessage(harness, owner.token, chatId, 'read me');
			const forum = await threadsRequest<{id: string}>(harness, owner.token)
				.post(`/guilds/${guildId}/channels`)
				.body({name: 'forum', type: ChannelTypes.GUILD_FORUM})
				.execute();
			const poll = await createBuilder<{id: string}>(harness, owner.token)
				.post(`/channels/${chatId}/messages`)
				.body({
					poll: {question: {text: 'Q'}, answers: [{poll_media: {text: 'A'}}, {poll_media: {text: 'B'}}], duration: 1},
				})
				.execute();
			// Their own message, from an earlier membership.
			const member = await createTestAccount(harness);
			await saved({sections: [{type: 'rules', enabled: false}]});
			await join(member);
			const own = await sendMessage(harness, member.token, chatId, 'mine');
			const ownThread = await threadsRequest<{id: string}>(harness, member.token)
				.post(`/channels/${chatId}/threads`)
				.body({name: 'own', type: ChannelTypes.PUBLIC_THREAD})
				.expect(201)
				.execute();
			await leaveGuild(harness, member.token, guildId);
			pass(1000);
			await saved({sections: [{type: 'rules', enabled: true}]});
			await join(member);
			const request = () => threadsRequest(harness, member.token);
			const attempts = {
				message: () => post(member),
				edit: () => request().patch(`/channels/${chatId}/messages/${own.id}`).body({content: 'changed'}).executeRaw(),
				attachment: () =>
					request()
						.post(`/channels/${chatId}/attachments`)
						.body({attachments: [{id: 0, filename: 'a.txt', file_size: 5, content_type: 'text/plain'}]})
						.executeRaw(),
				vote: () =>
					request()
						.put(`/channels/${chatId}/polls/${poll.id}/answers/@me`)
						.body({answer_ids: [1]})
						.executeRaw(),
				typing: () => request().post(`/channels/${chatId}/typing`).body(null).executeRaw(),
				reaction: () =>
					request()
						.put(`/channels/${chatId}/messages/${message.id}/reactions/${encodeURIComponent('👍')}/@me`)
						.body(null)
						.executeRaw(),
				'thread without a message': () =>
					request()
						.post(`/channels/${chatId}/threads`)
						.body({name: 'y', type: ChannelTypes.PUBLIC_THREAD})
						.executeRaw(),
				'thread name': () => request().patch(`/channels/${ownThread.id}`).body({name: 'renamed'}).executeRaw(),
				thread: () =>
					request().post(`/channels/${chatId}/messages/${message.id}/threads`).body({name: 'x'}).executeRaw(),
				post: () =>
					request()
						.post(`/channels/${forum.id}/threads`)
						.body({name: 'x', message: {content: 'x'}})
						.executeRaw(),
			};
			for (const [name, attempt] of Object.entries(attempts)) {
				const {response, text} = await attempt();
				expect(response.status, name).toBe(403);
				// Old clients show the message as it is.
				expect(JSON.parse(text), name).toMatchObject({
					code: 'SOVERIX_RULES_REQUIRED',
					message: expect.stringContaining('Accept the rules of this community'),
				});
			}
			const read = await createBuilder(harness, member.token).get(`/channels/${chatId}/messages`).executeRaw();
			expect(read.response.status).toBe(200);
			await accept(member);
			for (const [name, attempt] of Object.entries(attempts)) {
				const {response, text} = await attempt();
				expect(response.status, `${name} ${text}`).toBeLessThan(300);
			}
		});

		test('leave the reason of a real timeout alone', async () => {
			await saved({enabled: true, sections: [RULES]});
			const member = await join();
			await accept(member);
			await createBuilder(harness, owner.token)
				.patch(`/guilds/${guildId}/members/${member.userId}`)
				.body({communication_disabled_until: new Date(Date.now() + 600_000).toISOString()})
				.execute();
			const thread = threadsRequest(harness, member.token)
				.post(`/channels/${chatId}/threads`)
				.body({name: 'x', type: ChannelTypes.PUBLIC_THREAD})
				.executeRaw();
			expect(await codeOf(thread)).toBe('COMMUNICATION_DISABLED');
		});

		test('never show the member as timed out', async () => {
			await saved({enabled: true, sections: [RULES]});
			const member = await join();
			await post(member);
			const shown = await getMember(harness, owner.token, guildId, member.userId);
			expect(shown.communication_disabled_until ?? null).toBeNull();
			const stored = await getGuildRepository().getMember(gid(), uid(member));
			expect(stored!.communicationDisabledUntil).toBeNull();
		});

		test('refuse voice, also for listeners of a stage', async () => {
			await saved({enabled: true, sections: [RULES]});
			const member = await join();
			const voice = await createChannel(harness, owner.token, guildId, 'voice', ChannelTypes.GUILD_VOICE);
			const unused = new Proxy(
				{},
				{
					get() {
						throw new Error('allowed');
					},
				},
			) as never;
			const service = new VoiceService(
				unused,
				getGuildRepository(),
				getUserRepository(),
				getChannelRepository(),
				unused,
				unused,
				getInstanceConfigRepository(),
				unused,
			);
			const request = {guildId: gid(), channelId: createChannelID(BigInt(voice.id)), userId: uid(member)};
			await expect(service.getVoiceToken(request)).rejects.toMatchObject({code: 'SOVERIX_RULES_REQUIRED'});
			const channel = await getChannelRepository().channelData.findUnique(request.channelId);
			const listen = async () =>
				await service['admitStageListeners'](
					[{connectionId: 'a', userId: uid(member)} as never, {connectionId: 'b', userId: uid(old)} as never],
					channel!,
					gid(),
					false,
				);
			expect([...(await listen()).denied]).toEqual([['a', 'token_failed']]);
			await accept(member);
			await expect(service.getVoiceToken(request)).rejects.not.toMatchObject({code: 'SOVERIX_RULES_REQUIRED'});
			expect((await listen()).denied.size).toBe(0);
		});

		test('can only be accepted in the version that was read', async () => {
			await saved({enabled: true, sections: [RULES]});
			const member = await join();
			await saved({sections: [{...RULES, rules: [{title: 'Be kinder', text: ''}]}]});
			expect(await codeOf(act(member, 'accept', {version: 1}))).toBe('SOVERIX_ONBOARDING_RULES_CHANGED');
			await accept(member, 2);
			expect((await onboarding.getMember(gid(), uid(member)))!.rules_version).toBe(2);
			// A later change asks nobody again.
			await saved({sections: [{...RULES, rules: [{title: 'Be kindest', text: ''}]}]});
			expect((await post(member)).response.status).toBe(200);
		});

		test('let everybody go when they are turned off, and ask only new members after that', async () => {
			await saved({enabled: true, sections: [RULES]});
			const member = await join();
			await saved({sections: [{type: 'rules', enabled: false}]});
			expect((await post(member)).response.status).toBe(200);
			pass(1000);
			await saved({sections: [{type: 'rules', enabled: true}]});
			expect((await post(member)).response.status).toBe(200);
			expect(await codeOf(post(await join()))).toBe('SOVERIX_RULES_REQUIRED');
		});

		test('hold nobody back while the instance has the onboarding turned off', async () => {
			await saved({enabled: true, sections: [RULES]});
			const member = await join();
			await onboarding.setEnabled(false);
			await soverixOnboardingCache.changed();
			expect((await post(member)).response.status).toBe(200);
			expect(await onboarding.getMember(gid(), uid(await join()))).toBeNull();
		});

		test('start again for somebody who left and came back', async () => {
			await saved({enabled: true, sections: [RULES]});
			const member = await join();
			await accept(member);
			expect((await post(member)).response.status).toBe(200);
			await leaveGuild(harness, member.token, guildId);
			expect(await onboarding.getMember(gid(), uid(member))).toBeNull();
			pass(1000);
			await join(member);
			expect(await codeOf(post(member))).toBe('SOVERIX_RULES_REQUIRED');
		});

		test('do not hold back people whom staff adds', async () => {
			await saved({enabled: true, sections: [RULES]});
			const added = await createTestAccount(harness);
			const {guildService} = createTestGuildStack();
			await guildService.members.addUserToGuild({
				userId: uid(added),
				guildId: gid(),
				initiatorId: uid(owner),
				requestCache: createRequestCache(),
			});
			expect(await isSoverixRulesPending(gid(), uid(added))).toBe(false);
			expect(await onboarding.getMember(gid(), uid(added))).toBeNull();
		});

		describe('and direct messages', () => {
			test('the community alone does not let a pending member write to others', async () => {
				await saved({enabled: true, sections: [RULES]});
				const member = await join();
				const dm = await createDmChannel(harness, member.token, old.userId);
				expect(await codeOf(post(member, dm.id))).toBe('SOVERIX_RULES_REQUIRED');
				await accept(member);
				expect((await post(member, dm.id)).response.status).toBe(200);
			});

			test('others can write to them, and then they can answer', async () => {
				await saved({enabled: true, sections: [RULES]});
				const member = await join();
				const dm = await createDmChannel(harness, old.token, member.userId);
				expect((await post(old, dm.id)).response.status).toBe(200);
				expect((await post(member, dm.id)).response.status).toBe(200);
			});

			test('friends and earlier conversations go on', async () => {
				const [friend, known] = [await createTestAccount(harness), await createTestAccount(harness)];
				await createFriendship(harness, friend, old);
				const other = await setupTestGuildWithMembers(harness, 0);
				const channel = await createChannel(harness, other.owner.token, other.guild.id, 'chat');
				const code = (await createChannelInvite(harness, other.owner.token, channel.id)).code;
				for (const account of [known, old]) await acceptInvite(harness, account.token, code);
				const dm = await createDmChannel(harness, known.token, old.userId);
				expect((await post(known, dm.id)).response.status).toBe(200);
				await leaveGuild(harness, known.token, other.guild.id);

				await saved({enabled: true, sections: [RULES]});
				await join(friend);
				await join(known);
				const friendDm = await createDmChannel(harness, friend.token, old.userId);
				expect((await post(friend, friendDm.id)).response.status).toBe(200);
				expect((await post(known, dm.id)).response.status).toBe(200);
			});

			test('another shared community still counts', async () => {
				const member = await createTestAccount(harness);
				const other = await setupTestGuildWithMembers(harness, 0);
				const channel = await createChannel(harness, other.owner.token, other.guild.id, 'chat');
				const code = (await createChannelInvite(harness, other.owner.token, channel.id)).code;
				for (const account of [member, old]) await acceptInvite(harness, account.token, code);
				await saved({enabled: true, sections: [RULES]});
				await join(member);
				const dm = await createDmChannel(harness, member.token, old.userId);
				expect((await post(member, dm.id)).response.status).toBe(200);
			});
		});
	});

	describe('progress', () => {
		test('goes on where the member left, and ends once', async () => {
			await saved({enabled: true, sections: [INTRO, RULES]});
			const member = await join();
			const {state} = await createBuilder<{state: SoverixOnboardingState}>(harness, member.token)
				.patch(`${base()}/@me`)
				.body({step: 'rules', channel_id: chatId})
				.execute();
			expect(state).toMatchObject({step: 'rules', channel_id: chatId, finished: false});
			expect(await codeOf(act(member, 'finish'))).toBe('SOVERIX_RULES_REQUIRED');
			await accept(member);
			expect((await act(member, 'finish')).response.status).toBe(200);
			expect(await stateOf(member)).toMatchObject({step: null, finished: true, channel_id: chatId});
			const list = await createBuilder<SoverixOnboardingListResponse>(harness, member.token)
				.get('/users/@me/soverix-onboarding')
				.execute();
			expect(list.guilds).toEqual([
				{guild_id: guildId, has_rules: true, has_roles: false, state: expect.objectContaining({finished: true})},
			]);
		});

		test('two writes at the same time do not undo an acceptance', async () => {
			await saved({enabled: true, sections: [INTRO, RULES]});
			const member = await join();
			const row = (await onboarding.getMember(gid(), uid(member)))!;
			await accept(member);
			await onboarding.updateMember(row, {step: 'intro'});
			expect(await stateOf(member)).toMatchObject({rules_pending: false, step: 'intro'});
		});

		test('is only for members', async () => {
			await saved({enabled: true, sections: [RULES]});
			const stranger = await createTestAccount(harness);
			expect((await createBuilder(harness, stranger.token).get(base()).executeRaw()).response.status).toBe(403);
			expect((await act(stranger, 'accept', {version: 1})).response.status).toBe(403);
		});

		test('is in the data export, and gone with the member, the account and the community', async () => {
			await saved({enabled: true, sections: [RULES]});
			const member = await join();
			await accept(member);
			const files = await collectSoverixUserData(uid(member));
			expect(files.find(({name}) => name === 'soverix/onboarding.json')?.data).toEqual([
				expect.objectContaining({guild_id: guildId, rules_version: 1, rules_accepted_at: expect.any(String)}),
			]);
			await deleteSoverixOnboardingData(uid(member), [gid()]);
			expect(await onboarding.getMember(gid(), uid(member))).toBeNull();
			const other = await join();
			await onSoverixOnboardingGuildDeleted(gid());
			expect(await onboarding.getMember(gid(), uid(other))).toBeNull();
			expect(await onboarding.getGuild(gid())).toBeNull();
		});
	});

	describe('with the automation', () => {
		beforeEach(async () => {
			await automation.setEnabled(true);
			const module = {enabled: true, channel_id: chatId, text: 'Hi {user}'};
			await createBuilder(harness, owner.token)
				.put(`/guilds/${guildId}/soverix-automation`)
				.body({welcome: module, goodbye: module})
				.execute();
		});

		test('welcomes at the end, and only once', async () => {
			await saved({enabled: true, sections: [INTRO, RULES]});
			const member = await join();
			expect(await queued()).toEqual([]);
			await accept(member);
			expect(await queued()).toEqual([]);
			await act(member, 'finish');
			await act(member, 'finish');
			await tick(25 * HOUR);
			expect(await queued()).toEqual([['welcome', member.userId]]);
		});

		test('welcomes a day after the rules when the rest was left', async () => {
			await saved({enabled: true, sections: [INTRO, RULES]});
			const [accepted, waiting] = [await join(), await join()];
			await tick(HOUR);
			await accept(accepted);
			await tick(23 * HOUR);
			expect(await queued()).toEqual([]);
			await tick(2 * HOUR);
			expect(await queued()).toEqual([['welcome', accepted.userId]]);
			await tick(48 * HOUR);
			expect(await queued()).not.toContainEqual(['welcome', waiting.userId]);
			expect(await hasSoverixOnboardingWork()).toBe(false);
		});

		test('welcomes a day after the join when there are no rules', async () => {
			await saved({enabled: true, sections: [INTRO]});
			const member = await join();
			expect(await queued()).toEqual([]);
			await tick(25 * HOUR);
			expect(await queued()).toEqual([['welcome', member.userId]]);
		});

		test('says no goodbye to somebody who was never welcomed', async () => {
			await saved({enabled: true, sections: [RULES]});
			const [gone, finished] = [await join(), await join()];
			await leaveGuild(harness, gone.token, guildId);
			expect(await queued()).toEqual([]);
			await accept(finished);
			await act(finished, 'finish');
			await automation.clearQueue(gid());
			await leaveGuild(harness, finished.token, guildId);
			expect(await queued()).toEqual([['goodbye', finished.userId]]);
		});

		test('without an onboarding the welcome goes out at once', async () => {
			const member = await join();
			expect(await queued()).toEqual([['welcome', member.userId]]);
		});

		test('automatic roles can wait for the rules', async () => {
			await autoRoles.setSwitchedOn(true);
			const roleId = (await createRole(harness, owner.token, guildId, {name: 'Member'})).id;
			const put = (patch: Record<string, unknown>) =>
				createBuilder(harness, owner.token)
					.put(`/guilds/${guildId}/soverix-automation/auto-role`)
					.body({enabled: true, role_ids: [roleId], delay_minutes: 0, accept_role_id: null, ...patch})
					.executeRaw();
			const give = async (time = 6 * MINUTE) => {
				pass(time);
				await runSoverixAutoRoleTick(deps());
				pass(5000);
				await runSoverixAutoRoleTick(deps());
			};
			expect((await put({accept_rules: true})).json).toMatchObject({accept_rules: true, rules_available: false});
			// An old client does not know the condition, and must not remove it.
			expect((await put({})).json).toMatchObject({accept_rules: true});
			const early = await join();
			await give();
			expect(await rolesOf(early)).toEqual([]);

			await saved({enabled: true, sections: [RULES]});
			const member = await join();
			await give();
			// Whoever was there before the rules has nothing to accept.
			expect(await rolesOf(early)).toEqual([roleId]);
			expect(await rolesOf(member)).toEqual([]);
			await accept(member);
			await give(5000);
			expect(await rolesOf(member)).toEqual([roleId]);
		});
	});

	describe('roles', () => {
		let red: string;
		let blue: string;
		const pick = (account: TestAccount, roleId: string, method: 'put' | 'delete' = 'put') =>
			createBuilder(harness, account.token)[method](`${base()}/@me/roles/${roleId}`).body(null).executeRaw();
		const picked = async (...args: Parameters<typeof pick>) => {
			const {response, json, text} = await pick(...args);
			expect(response.status, text).toBe(200);
			return json as SoverixOnboardingRoleResponse;
		};
		const setSections = async (sections: Array<Record<string, unknown>>) => {
			await createBuilder(harness, owner.token)
				.put(`/guilds/${guildId}/self-assignable-roles`)
				.body({sections})
				.execute();
		};

		beforeEach(async () => {
			await getInstanceConfigRepository().updateSelfAssignableRolesConfig({enabled: true, user_basis_points: 10000});
			red = (await createRole(harness, owner.token, guildId, {name: 'Red'})).id;
			blue = (await createRole(harness, owner.token, guildId, {name: 'Blue'})).id;
			await setSections([{content: 'Color', max_roles: 1, roles: [{id: red}, {id: blue}]}]);
			await setGuildFeatures(harness, guildId, {add: [GuildFeatures.SELF_ASSIGNABLE_ROLES_ENABLED]});
			await saved({enabled: true, sections: [RULES, {type: 'roles', enabled: true}]});
		});

		test('are given at once when the member passes the verification level', async () => {
			const member = await join();
			expect((await view(member)).sections[1]).toMatchObject({role_section_ids: [expect.any(String)]});
			expect((await picked(member, red)).result).toBe('given');
			expect((await picked(member, blue)).result).toBe('given');
			expect(await rolesOf(member)).toEqual([blue]);
			expect((await picked(member, blue, 'delete')).result).toBe('removed');
			expect(await rolesOf(member)).toEqual([]);
			// A role is no way around the rules.
			await picked(member, red);
			expect(await codeOf(post(member))).toBe('SOVERIX_RULES_REQUIRED');
		});

		test('wait for the verification level, and are not a way around it', async () => {
			await updateGuild(harness, owner.token, guildId, {verification_level: GuildVerificationLevel.HIGH});
			const member = await join();
			expect(await picked(member, red)).toMatchObject({result: 'waiting', state: {waiting_role_ids: [red]}});
			// One of the group: the new choice takes the place of the old one.
			expect((await picked(member, blue)).state?.waiting_role_ids).toEqual([blue]);
			await tick(5 * MINUTE);
			expect(await rolesOf(member)).toEqual([]);
			await tick(6 * MINUTE);
			expect(await rolesOf(member)).toEqual([blue]);
			expect((await stateOf(member))?.waiting_role_ids).toEqual([]);
		});

		test('are not given when they are not offered any more', async () => {
			await updateGuild(harness, owner.token, guildId, {verification_level: GuildVerificationLevel.HIGH});
			const [member, dropping] = [await join(), await join()];
			await picked(member, red);
			await picked(dropping, blue);
			expect((await picked(dropping, blue, 'delete')).state?.waiting_role_ids).toEqual([]);
			await setSections([{content: 'Color', max_roles: 1, roles: [{id: blue}]}]);
			await tick(11 * MINUTE);
			expect(await rolesOf(member)).toEqual([]);
			expect(await rolesOf(dropping)).toEqual([]);
			expect((await stateOf(member))?.waiting_role_ids).toEqual([]);
		});

		test('outside the offer cannot be picked', async () => {
			const staff = (await createRole(harness, owner.token, guildId, {name: 'Staff'})).id;
			const member = await join();
			expect(await codeOf(pick(member, staff))).toBe('SOVERIX_ONBOARDING_ROLE_UNAVAILABLE');
			expect(await codeOf(pick(member, guildId))).toBe('SOVERIX_ONBOARDING_ROLE_UNAVAILABLE');
			expect((await getGuildRepository().getMember(gid(), uid(member)))!.roleIds.has(createRoleID(BigInt(staff)))).toBe(
				false,
			);
		});
	});
});
