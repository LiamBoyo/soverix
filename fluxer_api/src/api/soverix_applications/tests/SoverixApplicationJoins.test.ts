// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	createTestAccount,
	createUniqueEmail,
	createUniqueUsername,
	enableSso,
	loginUser,
	setUserACLs,
	type TestAccount,
} from '@app/api/auth/tests/AuthTestUtils';
import {Config} from '@app/api/Config';
import {setGuildFeatures} from '@app/api/channel/tests/AnnouncementTestUtils';
import {createTestGuildStack} from '@app/api/channel/tests/CrosspostTestUtils';
import {acceptInvite} from '@app/api/guild/tests/GuildTestUtils';
import {guildVisitRepository} from '@app/api/guild/visits/GuildVisitorAccess';
import {getGatewayService, getKVClient} from '@app/api/middleware/ServiceRegistry';
import {
	getGuildRepository,
	getInstanceConfigRepository,
	getUserRepository,
} from '@app/api/middleware/ServiceSingletons';
import {createOAuth2Application, createUniqueApplicationName} from '@app/api/oauth/tests/OAuth2TestUtils';
import {soverixApplicationRepository as applications} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {
	codeOf,
	createSoverixApplicationGuild,
	type SoverixApplicationTestGuild,
	uid,
	WHY,
} from '@app/api/soverix_applications/tests/SoverixApplicationTestUtils';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {createTestWorkerHelpers} from '@app/api/test/SyncTaskWorkerService';
import {createBuilder, createBuilderWithoutAuth} from '@app/api/test/TestRequestBuilder';
import bulkAddGuildMembers from '@app/api/worker/tasks/admin_bulk/BulkAddGuildMembers';
import joinSingleCommunityMembers, {startSingleCommunityJoin} from '@app/api/worker/tasks/JoinSingleCommunityMembers';
import {clearWorkerDependencies, setWorkerDependenciesForTest} from '@app/api/worker/WorkerContext';
import {DiscoveryCategories} from '@fluxer/constants/src/DiscoveryConstants';
import {GuildFeatures, JoinSourceTypes} from '@fluxer/constants/src/GuildConstants';
import {GuildVisitSources} from '@fluxer/constants/src/GuildVisitConstants';
import {Headers} from '@fluxer/constants/src/Headers';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

/* Every way into a community. The numbers are the ones of the plan. */

const REQUIRED = 'SOVERIX_APPLICATION_REQUIRED';

describe('Soverix applications: every way in', () => {
	const autoJoin = Config.instance.autoJoinInviteCode;
	let harness: ApiTestHarness;
	let g: SoverixApplicationTestGuild;

	const register = async () => {
		const email = createUniqueEmail('applicant');
		const {token, user_id: userId} = await createBuilderWithoutAuth<{token: string; user_id: string}>(harness)
			.post('/auth/register')
			.body({
				email,
				username: createUniqueUsername('applicant'),
				global_name: 'Applicant',
				password: 'wants-to-get-in',
				date_of_birth: '2000-01-01',
				consent: true,
				invite_code: Config.instance.autoJoinInviteCode ? undefined : g.invite,
			})
			.execute();
		return {email, password: 'wants-to-get-in', token, userId} as TestAccount;
	};
	const expectOffer = async (account: TestAccount, invite: string | null) => {
		expect(await g.isMember(account)).toBe(false);
		expect((await g.own(account)).offers).toEqual([
			expect.objectContaining({guild: expect.objectContaining({id: g.guildId}), invite, fresh: true}),
		]);
	};
	/** Makes the application count as accepted. The same way in has to work then. */
	const approve = async (account: TestAccount) => {
		await applications.create(
			{
				guild_id: g.gid,
				user_id: uid(account),
				application_id: 'approved',
				status: 'approved',
				created_at: new Date(),
				changed_at: new Date(),
				until: new Date(Date.now() + 86_400_000),
				attempt: 1,
				rules_version: null,
				rules_accepted_at: null,
				join_source: JoinSourceTypes.INSTANT_INVITE,
				invite_code: null,
				inviter_id: null,
				decided_by: null,
				reason: null,
				reason_shared: false,
			},
			[],
		);
	};
	const expectJoined = async (account: TestAccount) => {
		expect(await g.isMember(account)).toBe(true);
		expect((await g.rowOf(account))?.status).toBe('joined');
		expect((await g.own(account)).offers).toEqual([]);
	};
	/** Puts the community into the discovery, with everything that comes with it. */
	const list = async () => {
		await createBuilder(harness, '')
			.post(`/test/guilds/${g.guildId}/member-count`)
			.body({member_count: 1000})
			.execute();
		const admin = await setUserACLs(harness, await createTestAccount(harness), [
			'admin:authenticate',
			'discovery:review',
		]);
		await g
			.as(g.owner)
			.post(`/guilds/${g.guildId}/discovery`)
			.body({description: 'Everybody is welcome here', category_type: DiscoveryCategories.GAMING})
			.execute();
		await createBuilder(harness, admin.token)
			.patch(`/admin/discovery/applications/${g.guildId}`)
			.body({status: 'approved'})
			.execute();
	};
	const installWorker = () => {
		setWorkerDependenciesForTest({
			kvClient: getKVClient(),
			userRepository: getUserRepository(),
			guildRepository: getGuildRepository(),
			gatewayService: getGatewayService(),
			instanceConfigRepository: getInstanceConfigRepository(),
			guildService: createTestGuildStack().guildService,
		} as never);
	};

	beforeEach(async () => {
		harness = await createApiTestHarness();
		g = await createSoverixApplicationGuild(harness);
		await g.turnOn();
	});
	afterEach(async () => {
		Config.instance.autoJoinInviteCode = autoJoin;
		clearWorkerDependencies();
		vi.restoreAllMocks();
		await harness.shutdown();
	});

	test('1. an invite', async () => {
		const account = await createTestAccount(harness);
		const attempt = () => g.as(account).post(`/invites/${g.invite}`).body(null).executeRaw();
		const {response, json} = await attempt();
		expect(response.status).toBe(403);
		expect(json).toMatchObject({code: REQUIRED, guild_id: g.guildId});
		await expectOffer(account, g.invite);
		await approve(account);
		await acceptInvite(harness, account.token, g.invite);
		await expectJoined(account);
	});

	test('2. a vanity link', async () => {
		await setGuildFeatures(harness, g.guildId, {add: [GuildFeatures.VANITY_URL]});
		await g.as(g.owner).patch(`/guilds/${g.guildId}/vanity-url`).body({code: 'clubhouse'}).execute();
		const account = await createTestAccount(harness);
		expect(await codeOf(g.as(account).post('/invites/clubhouse').body(null).executeRaw())).toBe(REQUIRED);
		expect(await g.isMember(account)).toBe(false);
		await g.apply(account, {invite: 'clubhouse'});
		expect((await g.rowOf(account))?.join_source).toBe(JoinSourceTypes.VANITY_URL);
		await approve(account);
		await g.as(account).post('/invites/clubhouse').body(null).executeRaw();
		await expectJoined(account);
	});

	test('3. signing in with an invite, which hides the error', async () => {
		const account = await createTestAccount(harness);
		const login = () => loginUser(harness, {email: account.email, password: account.password, invite_code: g.invite});
		await login();
		await expectOffer(account, g.invite);
		await approve(account);
		await login();
		await expectJoined(account);
	});

	test('4. signing up with an invite, which hides the error', async () => {
		await expectOffer(await register(), g.invite);
	});

	test('5. an automatic invite, by signing up and by single sign-on', async () => {
		Config.instance.autoJoinInviteCode = g.invite;
		await expectOffer(await register(), g.invite);
		const admin = await setUserACLs(harness, await createTestAccount(harness), [
			'admin:authenticate',
			'instance:config:update',
			'instance:config:view',
		]);
		await enableSso(harness, admin.token);
		const start = await createBuilderWithoutAuth<{state: string; client_binding: string}>(harness)
			.post('/auth/sso/start')
			.body({})
			.execute();
		const signedIn = await createBuilderWithoutAuth<{token: string; user_id: string}>(harness)
			.post('/auth/sso/complete')
			.body({code: `applicant-${Date.now()}@example.com`, state: start.state, client_binding: start.client_binding})
			.execute();
		const signedInAccount = {token: signedIn.token, userId: signedIn.user_id} as TestAccount;
		await g.as(signedInAccount).put('/users/@me/date-of-birth').body({date_of_birth: '2000-01-01'}).execute();
		await expectOffer(signedInAccount, g.invite);
	});

	test('6. the discovery', async () => {
		await list();
		const account = await createTestAccount(harness);
		const join = () => g.as(account).post(`/discovery/guilds/${g.guildId}/join`).body(null).executeRaw();
		expect(await codeOf(join())).toBe(REQUIRED);
		await expectOffer(account, null);
		await approve(account);
		expect((await join()).response.status).toBe(204);
		await expectJoined(account);
	});

	test('7. a visit', async () => {
		await getInstanceConfigRepository().updateGuildVisitsConfig({enabled: true, user_basis_points: 10000});
		await list();
		const visit = (account: TestAccount, source: number, invite: string | null) =>
			guildVisitRepository().upsert({
				user_id: uid(account),
				guild_id: g.gid,
				source,
				invite_code: invite,
				invite_expires_at: null,
				opened_at: new Date(),
				started_at: new Date(),
			} as never);
		Config.instance.autoJoinInviteCode = g.invite;
		for (const [source, invite] of [
			[GuildVisitSources.INVITE, g.invite],
			[GuildVisitSources.DISCOVERY, null],
			[GuildVisitSources.OPERATOR, null],
		] as const) {
			const account = await createTestAccount(harness);
			await visit(account, source, invite);
			const join = () => g.as(account).post(`/users/@me/guild-visits/${g.guildId}/join`).body(null).executeRaw();
			const {response, json, text} = await join();
			expect(json, `${source} ${response.status} ${text}`).toMatchObject({code: REQUIRED});
			expect(await g.isMember(account)).toBe(false);
			await approve(account);
			expect((await join()).response.status).toBe(200);
			await expectJoined(account);
		}
	});

	test('8. a single community cannot ask for applications, and joins go on when it becomes one later', async () => {
		const single = (enabled: boolean) =>
			getInstanceConfigRepository().setInstancePolicyConfig({
				single_community_enabled: enabled,
				single_community_guild_id: g.guildId,
			});
		await g.saved({enabled: false});
		await single(true);
		expect(await codeOf(g.save({enabled: true, questions: [WHY]}))).toBe('SOVERIX_APPLICATION_SINGLE_COMMUNITY');
		await single(false);
		await g.turnOn();
		const old = await createTestAccount(harness);
		expect(await g.isMember(old)).toBe(false);
		await single(true);
		expect(await g.isMember(await register())).toBe(true);
		installWorker();
		const worker = {addJob: vi.fn(async () => 1n)};
		await startSingleCommunityJoin(getKVClient(), worker as never, g.guildId);
		const [, payload] = worker.addJob.mock.calls[0] as unknown as [string, Record<string, unknown>];
		await joinSingleCommunityMembers(payload, createTestWorkerHelpers());
		expect(await g.isMember(old)).toBe(true);
	});

	test('9. staff adds people on purpose, one by one or in bulk', async () => {
		const admin = await setUserACLs(harness, await createTestAccount(harness), [
			'admin:authenticate',
			'guild:force_add_member',
		]);
		const [one, self] = [await createTestAccount(harness), admin];
		for (const account of [one, self]) {
			const {response, text} = await createBuilder(harness, admin.token)
				.put(`/admin/guilds/${g.guildId}/members/${account.userId}`)
				.body(null)
				.executeRaw();
			expect(response.status, text).toBe(200);
			expect(await g.isMember(account)).toBe(true);
		}
		// Whoever had an application open does not wait for an answer any more.
		const {applicant} = await g.apply();
		installWorker();
		const {getAdminRepository} = await import('@app/api/middleware/ServiceSingletons');
		const {getWorkerDependencies} = await import('@app/api/worker/WorkerContext');
		setWorkerDependenciesForTest({
			...getWorkerDependencies(),
			adminRepository: getAdminRepository(),
			snowflakeService: (await import('@app/api/middleware/ServiceRegistry')).getSnowflakeService(),
		} as never);
		await bulkAddGuildMembers(
			{guild_id: g.guildId, user_ids: [applicant.userId], admin_user_id: admin.userId, audit_log_reason: null},
			createTestWorkerHelpers(),
		);
		await expectJoined(applicant);
	});

	test('10. a bot', async () => {
		const app = await createOAuth2Application(harness, g.owner.token, {
			name: createUniqueApplicationName(),
			redirect_uris: ['https://example.com/callback'],
			bot_public: true,
		});
		await g
			.as(g.owner)
			.post('/oauth2/authorize/consent')
			.body({client_id: app.application.id, scope: 'bot', guild_id: g.guildId, permissions: '0'})
			.execute();
		expect(await g.isMember({userId: app.botUserId})).toBe(true);
	});

	test('members from before are not touched, also when the gateway asks for them again', async () => {
		const member = g.members[0]!;
		expect(await g.isMember(member)).toBe(true);
		await acceptInvite(harness, member.token, g.invite);
		expect(await g.rowOf(member)).toBeNull();
	});

	test('stay closed while the instance has them turned off, also for whoever was accepted', async () => {
		await applications.setEnabled(false);
		const account = await createTestAccount(harness);
		const join = () => g.as(account).post(`/invites/${g.invite}`).body(null).executeRaw();
		expect(await codeOf(join())).toBe('SOVERIX_APPLICATIONS_PAUSED');
		await approve(account);
		expect(await codeOf(join())).toBe('SOVERIX_APPLICATIONS_PAUSED');
		expect(await g.isMember(account)).toBe(false);
		// The owner can still open the community.
		expect(await g.saved({enabled: false})).toMatchObject({available: false, enabled: false});
		await acceptInvite(harness, account.token, g.invite);
		expect(await g.isMember(account)).toBe(true);
	});

	test('nobody gets in when the table cannot be read', async () => {
		const account = await createTestAccount(harness);
		vi.spyOn(applications, 'getGuild').mockRejectedValue(new Error('no database'));
		const {response} = await g.as(account).post(`/invites/${g.invite}`).body(null).executeRaw();
		expect(response.status).toBe(500);
		expect(await g.isMember(account)).toBe(false);
	});

	test('an accepted application lets them in once', async () => {
		const account = await createTestAccount(harness);
		await approve(account);
		await acceptInvite(harness, account.token, g.invite);
		await g.as(account).delete(`/users/@me/guilds/${g.guildId}`).executeRaw();
		expect(await g.isMember(account)).toBe(false);
		expect(await codeOf(g.as(account).post(`/invites/${g.invite}`).body(null).executeRaw())).toBe(REQUIRED);
	});

	test('a refused join does not use up the invite', async () => {
		const single = await g
			.as(g.owner)
			.post(`/channels/${g.channelId}/invites`)
			.body({max_uses: 1, unique: true})
			.execute();
		const account = await createTestAccount(harness);
		await g.as(account).post(`/invites/${single.code}`).body(null).executeRaw();
		const {uses} = await g.as(g.owner).get(`/invites/${single.code}?with_counts=true`).execute();
		expect(uses ?? 0).toBe(0);
		expect((await g.form(account, `invite=${single.code}`)).guild.id).toBe(g.guildId);
	});

	describe('for clients that cannot show the form', () => {
		const join = async (headers: Record<string, string>) => {
			const request = g
				.as(await createTestAccount(harness))
				.post(`/invites/${g.invite}`)
				.body(null);
			for (const [name, value] of Object.entries(headers)) request.header(name, value);
			return (await request.executeRaw()).json as {code: string; message: string};
		};
		const url = () => `/apply/${g.guildId}`;

		test('the error says what to do, in their language', async () => {
			const english = await join({});
			expect(english.code).toBe(REQUIRED);
			expect(english.message).toContain('apply');
			expect(english.message).toContain(url());
			const account = await createTestAccount(harness);
			await g.as(account).patch('/users/@me/settings').body({locale: 'hu'}).execute();
			const {json} = await g.as(account).post(`/invites/${g.invite}`).body(null).executeRaw();
			expect((json as {message: string}).message).toContain('jelentkezni kell');
			expect((json as {message: string}).message).toContain(url());
		});

		test('an old web or desktop client gets the code whose text it shows, a new one gets ours', async () => {
			const old = await join({[Headers.X_FLUXER_CAPABILITIES]: 'guild_visits,gift_links'});
			expect(old.code).toBe('ACCOUNT_LIMITED');
			expect(old.message).toContain(url());
			const fresh = await join({[Headers.X_FLUXER_CAPABILITIES]: 'guild_visits,soverix_applications'});
			expect(fresh.code).toBe(REQUIRED);
			await applications.setEnabled(false);
			const paused = await join({[Headers.X_FLUXER_CAPABILITIES]: 'guild_visits,gift_links'});
			expect(paused.message).toContain('at the moment');
		});

		test('the official mobile app gets the code whose text it shows, with the link', async () => {
			const runtime = Buffer.from(JSON.stringify({client_runtime: 'flutter'})).toString('base64');
			const app = await join({'x-fluxer-client-properties': runtime});
			expect(app.code).toBe('NEW_CONVERSATIONS_LIMITED');
			expect(app.message).toContain(url());
			await applications.setEnabled(false);
			expect((await join({'x-fluxer-client-properties': runtime})).message).toContain('at the moment');
		});
	});
});
