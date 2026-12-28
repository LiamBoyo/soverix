// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createGuildID, createUserID, createWebhookID} from '@app/api/BrandedTypes';
import {
	addGuildMember,
	createAnnouncementSourceGuild,
	createAnnouncementTargetGuild,
	follow,
	grantGuildRole,
} from '@app/api/channel/tests/AnnouncementTestUtils';
import {createGuild} from '@app/api/channel/tests/ChannelTestUtils';
import {ensureSessionStarted} from '@app/api/message/tests/MessageTestUtils';
import {profileSubstringBlocklistCache} from '@app/api/middleware/ProfileSubstringBlocklistCache';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {createOAuth2Application} from '@app/api/oauth/tests/OAuth2TestUtils';
import {setSoverixSender} from '@app/api/soverix_automation/SoverixAutomationSenderAccount';
import {createSystemBot} from '@app/api/soverix_automation/tests/SoverixSenderTestUtils';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {HTTP_STATUS} from '@app/api/test/TestConstants';
import {createBuilder, createBuilderWithoutAuth} from '@app/api/test/TestRequestBuilder';
import {createWebhook, executeWebhook, getChannelWebhooks} from '@app/api/webhook/tests/WebhookTestUtils';
import {WebhookRepository} from '@app/api/webhook/WebhookRepository';
import {APIErrorCodes} from '@fluxer/constants/src/ApiErrorCodes';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {UserFlags} from '@fluxer/constants/src/UserConstants';
import type {MessageResponse} from '@fluxer/schema/src/domains/message/MessageResponseSchemas';
import {afterAll, beforeAll, beforeEach, describe, expect, test} from 'vitest';

const BANNED = 'blockedslug';
const BANNED_NAMES = ['The BlockedSlug', 'Sovi'];

describe('Names of webhooks, followed channels and applications', () => {
	let harness: ApiTestHarness;

	beforeAll(async () => {
		harness = await createApiTestHarness();
	});
	beforeEach(async () => {
		await harness.reset();
		profileSubstringBlocklistCache.resetForTesting();
		profileSubstringBlocklistCache.add('username', BANNED);
	});
	afterAll(async () => {
		profileSubstringBlocklistCache.resetForTesting();
		await harness?.shutdown();
	});

	async function makeStaff(account: TestAccount): Promise<void> {
		await createBuilder(harness, '')
			.patch(`/test/users/${account.userId}/flags`)
			.body({flags: UserFlags.STAFF.toString()})
			.expect(HTTP_STATUS.OK)
			.execute();
	}

	async function world(staffOwner = false) {
		const owner = await createTestAccount(harness);
		if (staffOwner) await makeStaff(owner);
		const guild = await createGuild(harness, owner.token, 'Community');
		return {owner, guild, channelId: guild.system_channel_id!};
	}

	const create = (token: string, channelId: string, name: string) =>
		createBuilder(harness, token).post(`/channels/${channelId}/webhooks`).body({name});
	const blocked = (builder: ReturnType<typeof create>) =>
		builder.expect(HTTP_STATUS.FORBIDDEN, APIErrorCodes.CONTENT_BLOCKED).execute();

	describe('webhooks', () => {
		test.each(BANNED_NAMES)('refuses %s for a new webhook and as a new name', async (name) => {
			const {owner, channelId} = await world();
			await blocked(create(owner.token, channelId, name));
			const webhook = await createWebhook(harness, channelId, owner.token, 'Builds');
			await blocked(createBuilder(harness, owner.token).patch(`/webhooks/${webhook.id}`).body({name}));
			await blocked(createBuilderWithoutAuth(harness).patch(`/webhooks/${webhook.id}/${webhook.token}`).body({name}));
			expect((await getChannelWebhooks(harness, channelId, owner.token)).map((hook) => hook.name)).toEqual(['Builds']);
		});

		test.each(BANNED_NAMES)('allows %s everywhere in a community of staff, whoever makes it', async (name) => {
			const {owner, guild, channelId} = await world(true);
			const manager = await createTestAccount(harness);
			await addGuildMember(harness, owner, guild, manager);
			await grantGuildRole(harness, owner, guild.id, manager, Permissions.MANAGE_WEBHOOKS);
			const webhook = await createWebhook(harness, channelId, manager.token, name);
			await createBuilder(harness, manager.token).patch(`/webhooks/${webhook.id}`).body({name: 'Builds'}).execute();
			await createBuilder(harness, manager.token).patch(`/webhooks/${webhook.id}`).body({name}).execute();
			const {json} = await executeWebhook(
				harness,
				webhook.id,
				webhook.token,
				{content: 'hello', username: name, wait: true},
				200,
			);
			expect(json?.author.username).toBe(name);
		});

		test('gives a staff member no exemption in the community of somebody else', async () => {
			const {owner, guild, channelId} = await world();
			const staff = await createTestAccount(harness);
			await makeStaff(staff);
			await addGuildMember(harness, owner, guild, staff);
			await grantGuildRole(harness, owner, guild.id, staff, Permissions.MANAGE_WEBHOOKS);
			await blocked(create(staff.token, channelId, 'Sovi'));
		});

		test.each(['', '/slack'])('answers 400 with the field for a refused username (address%s)', async (suffix) => {
			const {owner, channelId} = await world();
			const webhook = await createWebhook(harness, channelId, owner.token, 'Builds');
			for (const username of BANNED_NAMES) {
				const {response, text} = await createBuilderWithoutAuth(harness)
					.post(`/webhooks/${webhook.id}/${webhook.token}${suffix}`)
					.body({content: 'hello', text: 'hello', username})
					.executeRaw();
				expect(response.status).toBe(HTTP_STATUS.BAD_REQUEST);
				expect(response.headers.get('retry-after')).toBeNull();
				const body = JSON.parse(text);
				expect(body.code).toBe(APIErrorCodes.INVALID_FORM_BODY);
				expect(body.errors).toEqual([
					{path: 'username', message: expect.stringContaining('Send another username, or leave it out')},
				]);
			}
			const messages = await createBuilder<Array<MessageResponse>>(harness, owner.token)
				.get(`/channels/${channelId}/messages`)
				.execute();
			expect(messages.filter((message) => message.webhook_id)).toEqual([]);
			await executeWebhook(harness, webhook.id, webhook.token, {content: 'hello', username: 'Soviet news'});
		});

		test('keeps a name that was saved before it was banned, until it is changed', async () => {
			const {owner, channelId} = await world();
			const webhook = await createWebhook(harness, channelId, owner.token, 'Later banned');
			profileSubstringBlocklistCache.add('username', 'later banned');
			const send = (username?: string) =>
				executeWebhook(harness, webhook.id, webhook.token, {content: 'hello', username, wait: true}, 200);
			expect((await send()).json?.author.username).toBe('Later banned');
			const save = (body: object) => createBuilder(harness, owner.token).patch(`/webhooks/${webhook.id}`).body(body);
			await save({name: 'Later banned', avatar: null}).execute();
			await save({name: 'Builds'}).execute();
			await save({name: 'Later banned'}).expect(HTTP_STATUS.FORBIDDEN, APIErrorCodes.CONTENT_BLOCKED).execute();
		});
	});

	describe('followed channels', () => {
		async function followedName(
			sourceName: string,
			options: {channelName?: string; staff?: 'source' | 'target'; locale?: string} = {},
		): Promise<string> {
			const source = await createAnnouncementSourceGuild(harness, sourceName);
			const target = await createAnnouncementTargetGuild(harness);
			await addGuildMember(harness, source.owner, source.guild, target.owner);
			if (options.staff) await makeStaff((options.staff === 'source' ? source : target).owner);
			if (options.locale) {
				await getUserRepository().patchUpsert(createUserID(BigInt(target.owner.userId)), {locale: options.locale});
			}
			if (options.channelName) {
				await createBuilder(harness, source.owner.token)
					.patch(`/channels/${source.ann.id}`)
					.body({name: options.channelName})
					.execute();
			}
			const {webhook_id} = await follow(harness, target.owner.token, source.ann.id, target.t1.id);
			return (await new WebhookRepository().findUnique(createWebhookID(BigInt(webhook_id))))!.name!;
		}

		test('keeps the name of a community of staff', async () => {
			expect(await followedName('BlockedSlug', {staff: 'source'})).toBe('BlockedSlug #news');
		});
		test('uses the name of the channel for a banned community, also when staff follows it', async () => {
			expect(await followedName('BlockedSlug')).toBe('#news');
			expect(await followedName('Sovi', {staff: 'target'})).toBe('#news');
		});
		test('uses a neutral name when the channel is banned too', async () => {
			expect(await followedName('BlockedSlug', {channelName: 'sovi'})).toBe('Announcements');
			expect(await followedName('BlockedSlug', {channelName: 'sovi', locale: 'hu'})).toBe('K\u00f6zlem\u00e9nyek');
		});
	});

	describe('applications', () => {
		const createApp = (token: string, name: string) =>
			createBuilder(harness, token).post('/oauth2/applications').body({name, redirect_uris: []});
		const patch = (token: string, path: string, body: object) =>
			createBuilder(harness, token).patch(`/oauth2/applications/${path}`).body(body);

		test.each(BANNED_NAMES)('refuses %s for a new application, a new name and the bot', async (name) => {
			const {token} = await createTestAccount(harness);
			await blocked(createApp(token, name));
			const {application} = await createOAuth2Application(harness, token, {name: 'Helper'});
			await blocked(patch(token, application.id, {name}));
			await blocked(patch(token, `${application.id}/bot`, {username: name.replace(' ', '_')}));
		});

		test('refuses a banned name that gives the bot a random username', async () => {
			const {token} = await createTestAccount(harness);
			await blocked(createApp(token, `${'x'.repeat(40)} BlockedSlug`));
		});

		test.each(BANNED_NAMES)('allows %s when the owner is staff', async (name) => {
			const owner = await createTestAccount(harness);
			await makeStaff(owner);
			const {application} = await createOAuth2Application(harness, owner.token, {name});
			await patch(owner.token, application.id, {name: 'Helper'}).execute();
			await patch(owner.token, application.id, {name}).execute();
			await patch(owner.token, `${application.id}/bot`, {username: 'Helper'}).execute();
			await patch(owner.token, `${application.id}/bot`, {username: name.replace(' ', '_')}).execute();
		});

		test('saves the other settings of an application with a name banned later', async () => {
			const {token} = await createTestAccount(harness);
			const {application} = await createOAuth2Application(harness, token, {name: 'Later banned'});
			profileSubstringBlocklistCache.add('username', 'later banned');
			await patch(token, application.id, {name: 'Later banned', bot_public: false}).execute();
		});
	});

	describe('Sovi as the name of a member', () => {
		test('is refused as a display name and a nickname, and Soviet is not', async () => {
			const {owner, guild} = await world();
			await ensureSessionStarted(harness, owner.token);
			const nick = (value: string) =>
				createBuilder(harness, owner.token).patch(`/guilds/${guild.id}/members/@me`).body({nick: value});
			await blocked(nick('S0vi'));
			await nick('Soviet').execute();
			await blocked(createBuilder(harness, owner.token).patch('/users/@me').body({global_name: 'Sovi'}));
			await createBuilder(harness, owner.token).patch('/users/@me').body({global_name: 'Soviet'}).execute();
		});

		test('is allowed for the account the automation writes with, other banned names are not', async () => {
			const {owner, guild} = await world();
			const {id} = await createSystemBot(harness);
			const members = getGuildRepository();
			const ownerRow = (await members.getMember(
				createGuildID(BigInt(guild.id)),
				createUserID(BigInt(owner.userId)),
			))!.toRow();
			await members.upsertMember({...ownerRow, user_id: id, nick: null, role_ids: null});
			const nick = (value: string) =>
				createBuilder(harness, owner.token).patch(`/guilds/${guild.id}/members/${id}`).body({nick: value});
			await blocked(nick('Sovi'));
			await setSoverixSender(id);
			await nick('Sovi').execute();
			await blocked(nick('Sovi BlockedSlug'));
		});
	});
});
