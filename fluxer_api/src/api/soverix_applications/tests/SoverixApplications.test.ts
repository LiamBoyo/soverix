// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createRoleID, createUserID, type UserID} from '@app/api/BrandedTypes';
import {createTestGuildStack} from '@app/api/channel/tests/CrosspostTestUtils';
import {
	addMemberRole,
	createChannel,
	createRole,
	leaveGuild,
	removeMemberRole,
} from '@app/api/guild/tests/GuildTestUtils';
import {getMessages} from '@app/api/message/tests/MessageTestUtils';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {
	deleteSoverixApplicationData,
	onSoverixApplicationGuildDeleted,
} from '@app/api/soverix_applications/SoverixApplicationHooks';
import {
	runSoverixApplicationNews,
	runSoverixApplicationNotice,
	type SoverixApplicationNoticeKind,
} from '@app/api/soverix_applications/SoverixApplicationNotice';
import {soverixApplicationRepository as applications} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {
	hasSoverixApplicationWork,
	runSoverixApplicationTick,
} from '@app/api/soverix_applications/SoverixApplicationWorker';
import {
	codeOf,
	createSoverixApplicationGuild,
	type SoverixApplicationTestGuild,
	uid,
	WHY,
} from '@app/api/soverix_applications/tests/SoverixApplicationTestUtils';
import {collectSoverixUserData} from '@app/api/soverix_levels/SoverixUserDataExport';
import {soverixOnboardingCache} from '@app/api/soverix_onboarding/SoverixOnboardingCache';
import {soverixOnboardingRepository as onboarding} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {createTestWorkerHelpers} from '@app/api/test/SyncTaskWorkerService';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {GuildFeatures} from '@fluxer/constants/src/GuildConstants';
import {SOVERIX_APPLICATIONS_FEATURE} from '@fluxer/constants/src/SoverixApplicationConstants';
import {DELETED_USER_ID} from '@fluxer/constants/src/UserConstants';
import {MaxGuildsError} from '@fluxer/errors/src/domains/guild/MaxGuildsError';
import type {
	SoverixApplicationDecisionResponse,
	SoverixApplicationListResponse,
	SoverixQuestion,
} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';
import {generateSnowflake} from '@fluxer/snowflake/src/Snowflake';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

const DAY = 86_400_000;
const PICK: SoverixQuestion = {id: 'pick', type: 'multiple', text: 'What?', required: false, options: ['a', 'b', 'c']};
const RULES = {type: 'rules', enabled: true, rules: [{title: 'Be kind', text: ''}]};

/** Bans count for the address too, and every test account would share one. */
const ELSEWHERE = {ipAddress: '203.0.113.77'};

describe('Soverix applications', () => {
	let harness: ApiTestHarness;
	let g: SoverixApplicationTestGuild;
	const pass = (time: number) => vi.setSystemTime(Date.now() + time);
	const deps = () => ({
		guildService: createTestGuildStack().guildService,
		logger: createTestWorkerHelpers().logger,
	});
	const tick = async (time = 6000) => {
		pass(time);
		return await runSoverixApplicationTick(deps());
	};
	const onboard = async (sections: Array<unknown>) => {
		await onboarding.setEnabled(true);
		await g
			.as(g.owner)
			.put(`/guilds/${g.guildId}/soverix-onboarding/settings`)
			.body({enabled: true, sections})
			.execute();
	};
	const listed = async (reviewer: TestAccount, name?: 'open' | 'accepted' | 'rejected') => {
		const {response, json, text} = await g.list(reviewer, name);
		expect(response.status, text).toBe(200);
		return json as SoverixApplicationListResponse;
	};
	const idsIn = async (reviewer: TestAccount, name?: 'open' | 'accepted' | 'rejected') =>
		(await listed(reviewer, name)).applications.map(({applicant}) => applicant.user_id);
	const decided = async (...args: Parameters<SoverixApplicationTestGuild['decide']>) => {
		const {response, json, text} = await g.decide(...args);
		expect(response.status, text).toBe(200);
		return json as SoverixApplicationDecisionResponse;
	};
	const message = async (account: TestAccount, applicationId: string, kind: SoverixApplicationNoticeKind) => {
		const send = vi.fn(async (_userId: UserID, _content: string) => true);
		await runSoverixApplicationNotice(send, {
			guild_id: g.guildId,
			user_id: account.userId,
			application_id: applicationId,
			kind,
		});
		return send.mock.calls[0]?.[1] ?? null;
	};

	beforeEach(async () => {
		harness = await createApiTestHarness();
		// The shared generator keeps the clock it was first used with. The files after this one need the real one.
		generateSnowflake();
		vi.useFakeTimers({toFake: ['Date'], now: Date.now()});
		g = await createSoverixApplicationGuild(harness, 3);
	});
	afterEach(async () => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		await soverixOnboardingCache.refresh();
		await harness.shutdown();
	});

	describe('settings', () => {
		test('need a question, and mark the community for the clients', async () => {
			expect(await codeOf(g.save({enabled: true}))).toBe('SOVERIX_APPLICATION_QUESTIONS_EMPTY');
			expect((await g.turnOn()).enabled).toBe(true);
			const features = async () => (await getGuildRepository().findUnique(g.gid))!.features;
			expect(await features()).toContain(SOVERIX_APPLICATIONS_FEATURE);
			expect(await features()).not.toContain(GuildFeatures.VISITS_ENABLED);
			// No owner can take the mark away, or put it there.
			await g.as(g.owner).patch(`/guilds/${g.guildId}`).body({features: []}).execute();
			expect(await features()).toContain(SOVERIX_APPLICATIONS_FEATURE);
			await g.saved({enabled: false});
			expect(await features()).not.toContain(SOVERIX_APPLICATIONS_FEATURE);
		});

		test('refuse questions that make no sense', async () => {
			for (const question of [
				{...WHY, text: ' '},
				{...WHY, options: ['a', 'b']},
				{...PICK, options: ['a']},
				{...PICK, options: ['a', 'a']},
				{...PICK, options: Array.from({length: 11}, (_, index) => `${index}`)},
			]) {
				expect((await g.save({questions: [question]})).response.status).toBe(400);
			}
			expect((await g.save({questions: [WHY, WHY]})).response.status).toBe(400);
			const eleven = Array.from({length: 11}, (_, index) => ({...WHY, id: `q${index}`}));
			expect((await g.save({questions: eleven})).response.status).toBe(400);
		});

		test('are for managers, and who reads the answers is for administrators', async () => {
			const [manager, other] = g.members as [TestAccount, TestAccount];
			expect((await g.save({cooldown_days: 1}, manager)).response.status).toBe(403);
			const role = await createRole(harness, g.owner.token, g.guildId, {
				name: 'Manager',
				permissions: Permissions.MANAGE_GUILD.toString(),
			});
			await addMemberRole(harness, g.owner.token, g.guildId, manager.userId, role.id);
			expect(await g.saved({cooldown_days: 1}, manager)).toMatchObject({cooldown_days: 1, can_choose_reviewers: false});
			expect((await g.save({reviewer_user_ids: [manager.userId]}, manager)).response.status).toBe(403);
			const settings = await g.saved({reviewer_user_ids: [other.userId], reviewer_role_ids: [role.id]});
			expect(settings.reviewers.map(({user_id: id}) => id)).toEqual([other.userId]);
			// Sending the same list back is no change.
			await g.saved({reviewer_user_ids: [other.userId], cooldown_days: 2}, manager);
			expect(await codeOf(g.save({reviewer_role_ids: [g.guildId]}))).toBe('SOVERIX_APPLICATION_REVIEWER_INVALID');
			const stranger = await createTestAccount(harness);
			expect(await codeOf(g.save({reviewer_user_ids: [stranger.userId]}))).toBe('SOVERIX_APPLICATION_REVIEWER_INVALID');
		});

		test('ask what happens to the open applications', async () => {
			await g.turnOn();
			const {applicant} = await g.apply();
			const {response, json} = await g.save({enabled: false});
			expect(response.status).toBe(409);
			expect(json).toMatchObject({code: 'SOVERIX_APPLICATION_OPEN_LEFT', open_count: 1});
			expect((await g.as(g.owner).get(`${g.base}/settings`).execute()).enabled).toBe(true);
			await g.saved({enabled: false, open_applications: 'keep'});
			await tick();
			expect((await g.rowOf(applicant))?.status).toBe('open');
			await g.saved({enabled: true});
			await g.saved({enabled: false, open_applications: 'close'});
			await tick();
			expect((await g.rowOf(applicant))?.status).toBe('closed');
			expect((await g.own(applicant)).applications[0]).toMatchObject({status: 'closed', answers: null});
		});

		test('can accept everybody who waits when they are turned off', async () => {
			await g.turnOn();
			const {applicant} = await g.apply();
			const {applicant: banned} = await g.apply(await createTestAccount(harness, ELSEWHERE));
			await g.as(g.owner).put(`/guilds/${g.guildId}/bans/${banned.userId}`).body({}).expect(204).execute();
			await g.saved({enabled: false, open_applications: 'accept'});
			await tick();
			expect(await g.isMember(applicant)).toBe(true);
			expect((await g.rowOf(applicant))?.status).toBe('joined');
			expect(await g.isMember(banned)).toBe(false);
			expect((await g.rowOf(banned))?.status).toBe('closed');
		});

		test('warn about what gives people away', async () => {
			expect((await g.turnOn({channel_id: g.channelId})).warnings).toEqual(['channel_public', 'no_rules']);
			await g
				.as(g.owner)
				.patch(`/guilds/${g.guildId}`)
				.body({features: [GuildFeatures.VISITS_ENABLED]})
				.execute();
			await onboard([RULES]);
			expect((await g.as(g.owner).get(`${g.base}/settings`).execute()).warnings).toEqual([
				'channel_public',
				'preview_on',
			]);
		});

		test('log only that something changed', async () => {
			await g.turnOn({reviewer_user_ids: [g.members[0]!.userId]});
			const log = await g.as(g.owner).get(`/guilds/${g.guildId}/audit-logs`).execute();
			const text = JSON.stringify(log.audit_log_entries);
			expect(text).toContain('soverix_applications_questions');
			expect(text).toContain('soverix_applications_reviewers');
			expect(text).not.toContain('Why us?');
		});
	});

	describe('the form', () => {
		test('shows the rules and who reads the answers, without names of people', async () => {
			await onboard([{type: 'intro', enabled: true, title: 'Hello', text: 'Us'}, RULES]);
			const role = await createRole(harness, g.owner.token, g.guildId, {name: 'Jury'});
			await g.turnOn({reviewer_role_ids: [role.id], reviewer_user_ids: [g.members[0]!.userId]});
			const form = await g.form(await createTestAccount(harness));
			expect(form).toMatchObject({
				paused: null,
				intro: {title: 'Hello', text: 'Us'},
				rules: [{title: 'Be kind'}],
				rules_version: 1,
				questions: [WHY],
				readers: {role_names: ['Jury'], user_count: 1},
				application: null,
			});
			expect(JSON.stringify(form)).not.toContain(g.members[0]!.userId);
		});

		test('is not for whoever only knows the id of the community', async () => {
			await g.turnOn();
			const account = await createTestAccount(harness);
			const ask = (query: string) => codeOf(g.as(account).get(`/soverix/applications/form?${query}`).executeRaw());
			expect(await ask(`guild_id=${g.guildId}`)).toBe('SOVERIX_APPLICATION_FORM_UNAVAILABLE');
			expect(await ask('invite=nothing')).toBe('SOVERIX_APPLICATION_FORM_UNAVAILABLE');
			expect(await codeOf(g.submit(account, {invite: null}))).toBe('SOVERIX_APPLICATION_FORM_UNAVAILABLE');
			// A refused join is enough. Opening the form once is enough too: it does not open by itself again.
			await g.as(account).post(`/invites/${g.invite}`).body(null).executeRaw();
			expect((await g.own(account)).offers[0]).toMatchObject({fresh: true});
			expect((await g.form(account, `guild_id=${g.guildId}`)).guild.id).toBe(g.guildId);
			expect((await g.own(account)).offers[0]).toMatchObject({fresh: false});
			await g.as(account).delete(`/users/@me/soverix-applications/${g.guildId}/offer`).expect(204).execute();
			expect((await g.own(account)).offers).toEqual([]);
		});

		test('tells when the community takes none', async () => {
			await g.turnOn();
			const account = await createTestAccount(harness);
			await applications.setEnabled(false);
			expect((await g.form(account)).paused).toBe('instance');
			expect(await codeOf(g.submit(account))).toBe('SOVERIX_APPLICATIONS_PAUSED');
			await applications.setEnabled(true);
			const guild = (await getGuildRepository().findUnique(g.gid))!;
			await getGuildRepository().upsertPartial(
				g.gid,
				{features: new Set([...guild.features, GuildFeatures.RAID_DETECTED])},
				guild.toRow(),
			);
			expect((await g.form(account)).paused).toBe('raid');
			expect(await codeOf(g.submit(account))).toBe('SOVERIX_APPLICATIONS_PAUSED');
		});
	});

	describe('sending an application', () => {
		test('makes nobody a member, and keeps the questions as they were', async () => {
			await g.turnOn({questions: [WHY, PICK]});
			const {applicant, application} = await g.apply(undefined, {
				answers: [
					{id: 'why', answer: '  Because.  '},
					{id: 'pick', answer: ['c', 'a']},
				],
			});
			expect(await g.isMember(applicant)).toBe(false);
			await g.saved({questions: [{...WHY, text: 'Something else?'}]});
			const [review] = (await listed(g.owner)).applications;
			expect(review).toMatchObject({application_id: application.application_id, attempt: 1, status: 'open'});
			expect(review!.answers).toEqual([
				{...WHY, answer: 'Because.'},
				{...PICK, answer: ['a', 'c']},
			]);
			expect((await g.own(applicant)).applications[0]!.answers).toEqual(review!.answers);
		});

		test('checks every answer', async () => {
			await g.turnOn({
				questions: [WHY, PICK, {...PICK, id: 'one', type: 'single'}, {...WHY, id: 'short', type: 'short'}],
			});
			const account = await createTestAccount(harness);
			const good = {why: 'x', short: 'y'};
			const problem = async (answers: Record<string, string | Array<string>>) => {
				const list = Object.entries({...good, ...answers}).map(([id, answer]) => ({id, answer}));
				return (await g.submit(account, {answers: list})).json as Record<string, unknown>;
			};
			expect(await problem({why: '  '})).toMatchObject({question_id: 'why', problem: 'missing'});
			expect(await problem({why: 'x'.repeat(1001)})).toMatchObject({question_id: 'why', problem: 'too_long'});
			expect(await problem({short: 'x'.repeat(201)})).toMatchObject({question_id: 'short', problem: 'too_long'});
			expect(await problem({pick: ['d']})).toMatchObject({question_id: 'pick', problem: 'not_an_option'});
			expect(await problem({one: ['a', 'b']})).toMatchObject({question_id: 'one', problem: 'too_many'});
			expect(await problem({one: ['a']})).toMatchObject({status: 'open'});
		});

		test('needs the rules and the questions of now', async () => {
			await onboard([RULES]);
			await g.turnOn();
			const account = await createTestAccount(harness);
			expect(await codeOf(g.submit(account))).toBe('SOVERIX_APPLICATION_RULES_NOT_ACCEPTED');
			expect(await codeOf(g.submit(account, {rules_version: 7}))).toBe('SOVERIX_APPLICATION_FORM_CHANGED');
			expect(await codeOf(g.submit(account, {rules_version: 1, form_version: 9}))).toBe(
				'SOVERIX_APPLICATION_FORM_CHANGED',
			);
			await g.apply(account, {rules_version: 1});
		});

		test('happens once, also from two tabs', async () => {
			await g.turnOn();
			const account = await createTestAccount(harness);
			const results = await Promise.all([g.submit(account), g.submit(account)]);
			expect(results.filter(({response}) => response.status === 200)).toHaveLength(1);
			expect(await codeOf(g.submit(account))).toBe('SOVERIX_APPLICATION_ALREADY_OPEN');
			expect((await listed(g.owner)).open).toBe(1);
		});

		test('uses up an invite for one person, also when it is withdrawn', async () => {
			await g.turnOn();
			const {code} = await g
				.as(g.owner)
				.post(`/channels/${g.channelId}/invites`)
				.body({max_uses: 1, unique: true})
				.execute();
			const {applicant} = await g.apply(undefined, {invite: code});
			const other = await createTestAccount(harness);
			expect(await codeOf(g.submit(other, {invite: code}))).toBe('SOVERIX_APPLICATION_FORM_UNAVAILABLE');
			await g.as(applicant).delete(`/users/@me/soverix-applications/${g.guildId}`).execute();
			expect(await codeOf(g.submit(other, {invite: code}))).toBe('SOVERIX_APPLICATION_FORM_UNAVAILABLE');
			// Whoever applied before does not need another one.
			pass(DAY);
			await g.apply(applicant, {invite: null});
		});

		test('gives the invite back when it fails', async () => {
			await g.turnOn();
			const {code} = await g
				.as(g.owner)
				.post(`/channels/${g.channelId}/invites`)
				.body({max_uses: 1, unique: true})
				.execute();
			const account = await createTestAccount(harness);
			vi.spyOn(applications, 'create').mockRejectedValueOnce(new Error('no database'));
			expect((await g.submit(account, {invite: code})).response.status).toBe(500);
			await g.apply(account, {invite: code});
		});

		test('is not for banned users, and has a limit for one person', async () => {
			await g.turnOn();
			const account = await createTestAccount(harness, ELSEWHERE);
			await g.as(g.owner).put(`/guilds/${g.guildId}/bans/${account.userId}`).body({}).expect(204).execute();
			expect((await g.submit(account)).response.status).toBe(403);
			const {applicant} = await g.apply();
			const row = (await g.rowOf(applicant))!;
			const busy = await createTestAccount(harness);
			for (let index = 0; index < 10; index++) {
				await applications.create({...row, guild_id: BigInt(index + 1) as never, user_id: uid(busy)}, []);
			}
			expect(await codeOf(g.submit(busy))).toBe('SOVERIX_APPLICATION_TOO_MANY_OPEN');
		});

		test('can be taken back, and sent again an hour later', async () => {
			await g.turnOn();
			const {applicant} = await g.apply();
			const withdraw = () => g.as(applicant).delete(`/users/@me/soverix-applications/${g.guildId}`).executeRaw();
			expect((await withdraw()).json).toMatchObject({status: 'withdrawn', answers: null});
			expect(await codeOf(withdraw())).toBe('SOVERIX_APPLICATION_ALREADY_DECIDED');
			expect((await listed(g.owner)).applications).toEqual([]);
			expect(await codeOf(g.submit(applicant))).toBe('SOVERIX_APPLICATION_TOO_EARLY');
			pass(DAY / 24);
			await g.apply(applicant);
			expect((await listed(g.owner)).applications[0]!.attempt).toBe(2);
		});
	});

	describe('reviewing', () => {
		beforeEach(async () => {
			await g.turnOn();
		});

		test('accepting makes them a member at once', async () => {
			const {applicant, application} = await g.apply();
			const result = await decided(g.owner, applicant, application.application_id, {action: 'accept'});
			expect(result).toMatchObject({join_problem: null, application: {status: 'joined'}});
			expect(await g.isMember(applicant)).toBe(true);
			const member = await getGuildRepository().getMember(g.gid, uid(applicant));
			expect(member!.sourceInviteCode).toBe(g.invite);
			expect(await idsIn(g.owner, 'accepted')).toEqual([applicant.userId]);
			const log = await g.as(g.owner).get(`/guilds/${g.guildId}/audit-logs`).execute();
			expect(JSON.stringify(log)).toContain('soverix_application_decision');
			expect(JSON.stringify(log)).not.toContain('Because.');
		});

		test('whoever accepted the rules with the application is not asked again', async () => {
			await onboard([RULES]);
			const {applicant, application} = await g.apply(undefined, {rules_version: 1});
			await decided(g.owner, applicant, application.application_id, {action: 'accept'});
			const post = await g.as(applicant).post(`/channels/${g.channelId}/messages`).body({content: 'hi'}).executeRaw();
			expect(post.response.status).toBe(200);
			// With something left to show, the onboarding goes on after the rules.
			await onboard([RULES, {type: 'channels', enabled: true, channels: [{channel_id: g.channelId, text: ''}]}]);
			const second = await g.apply(undefined, {rules_version: 1});
			await decided(g.owner, second.applicant, second.application.application_id, {action: 'accept'});
			const {state} = await g.as(second.applicant).get(`/guilds/${g.guildId}/soverix-onboarding`).execute();
			expect(state).toMatchObject({rules_pending: false, step: 'channels', finished: false});
		});

		test('an accepted applicant without room for the community can join later', async () => {
			const {applicant, application} = await g.apply();
			const {GuildMemberOperationsService} = await import(
				'@app/api/guild/services/member/GuildMemberOperationsService'
			);
			const full = vi
				.spyOn(
					GuildMemberOperationsService.prototype as never as {enforceGuildLimit(): Promise<void>},
					'enforceGuildLimit',
				)
				.mockImplementation((async () => {
					throw new MaxGuildsError(100);
				}) as never);
			const result = await decided(g.owner, applicant, application.application_id, {action: 'accept'});
			expect(result).toMatchObject({join_problem: 'guild_limit', application: {status: 'approved'}});
			expect(await message(applicant, application.application_id, 'approved')).toContain(`/apply/${g.guildId}`);
			const join = () =>
				g.as(applicant).post(`/users/@me/soverix-applications/${g.guildId}/join`).body(null).executeRaw();
			expect(await codeOf(join())).toBe('MAX_GUILDS');
			full.mockRestore();
			expect((await join()).response.status).toBe(204);
			expect(await g.isMember(applicant)).toBe(true);
			expect((await g.rowOf(applicant))?.status).toBe('joined');
		});

		test('tells when the applicant was banned or is gone', async () => {
			const banned = await g.apply(await createTestAccount(harness, ELSEWHERE));
			await g.as(g.owner).put(`/guilds/${g.guildId}/bans/${banned.applicant.userId}`).body({}).expect(204).execute();
			expect((await listed(g.owner)).applications[0]).toMatchObject({banned: true});
			const accept = ({applicant, application}: typeof banned) =>
				codeOf(g.decide(g.owner, applicant, application.application_id, {action: 'accept'}));
			expect(await accept(banned)).toBe('SOVERIX_APPLICATION_APPLICANT_BANNED');
			expect((await g.rowOf(banned.applicant))?.status).toBe('open');
			const gone = await g.apply();
			await g
				.as(gone.applicant)
				.post('/users/@me/delete')
				.body({password: gone.applicant.password})

				.execute();
			expect(await accept(gone)).toBe('SOVERIX_APPLICATION_APPLICANT_GONE');
			// Rejecting still works.
			await decided(g.owner, gone.applicant, gone.application.application_id, {action: 'reject'});
		});

		test('of two reviewers one wins, and the other learns who', async () => {
			const [reviewer] = g.members as [TestAccount];
			await g.saved({reviewer_user_ids: [reviewer.userId]});
			const {applicant, application} = await g.apply();
			const results = await Promise.all([
				g.decide(g.owner, applicant, application.application_id, {action: 'accept'}),
				g.decide(reviewer, applicant, application.application_id, {action: 'reject'}),
			]);
			expect(results.map(({response}) => response.status).sort()).toEqual([200, 409]);
			const lost = results.find(({response}) => response.status === 409)!.json;
			expect(lost).toMatchObject({
				code: 'SOVERIX_APPLICATION_ALREADY_DECIDED',
				decided_by: {user_id: expect.any(String), user: expect.objectContaining({username: expect.any(String)})},
			});
			const rejected = (await g.rowOf(applicant))?.status === 'rejected';
			expect(await g.isMember(applicant)).toBe(!rejected);
			expect(await codeOf(g.decide(g.owner, applicant, 'another', {action: 'accept'}))).toBe(
				'SOVERIX_APPLICATION_UNKNOWN',
			);
		});

		test('the applicant gets the reason only when it is shared, and never who decided', async () => {
			const hidden = await g.apply();
			await decided(g.owner, hidden.applicant, hidden.application.application_id, {
				action: 'reject',
				reason: 'Too new',
			});
			const [own] = (await g.own(hidden.applicant)).applications;
			expect(own).toMatchObject({status: 'rejected', reason: null});
			expect(own!.reapply_at).toBe(new Date(Date.parse(own!.changed_at) + 7 * DAY).toISOString());
			expect(JSON.stringify(await g.own(hidden.applicant))).not.toContain(g.owner.userId);
			expect(await message(hidden.applicant, hidden.application.application_id, 'rejected')).not.toContain('Too new');
			const shared = await g.apply();
			await decided(g.owner, shared.applicant, shared.application.application_id, {
				action: 'reject',
				reason: 'Too new',
				share_reason: true,
			});
			expect((await g.own(shared.applicant)).applications[0]).toMatchObject({reason: 'Too new'});
			const dm = await message(shared.applicant, shared.application.application_id, 'rejected');
			expect(dm).toContain('Too new');
			const owner = (await getUserRepository().findUnique(uid(g.owner)))!;
			expect(dm).not.toContain(owner.username);
			// Once, whatever happens to the job.
			expect(await message(shared.applicant, shared.application.application_id, 'rejected')).toBeNull();
		});

		test('rejecting with a ban needs the permission to ban', async () => {
			const [reviewer] = g.members as [TestAccount];
			await g.saved({reviewer_user_ids: [reviewer.userId]});
			const {applicant, application} = await g.apply();
			expect((await listed(reviewer)).can_ban).toBe(false);
			expect((await g.decide(reviewer, applicant, application.application_id, {action: 'ban'})).response.status).toBe(
				403,
			);
			expect((await g.rowOf(applicant))?.status).toBe('open');
			const result = await decided(g.owner, applicant, application.application_id, {action: 'ban', reason: 'Spam'});
			expect(result).toMatchObject({ban_failed: false, application: {status: 'rejected'}});
			expect(await getGuildRepository().getBan(g.gid, uid(applicant))).not.toBeNull();
			pass(8 * DAY);
			expect((await g.submit(applicant)).response.status).toBe(403);
		});

		test('waits for the time the community chose', async () => {
			const {applicant, application} = await g.apply();
			await decided(g.owner, applicant, application.application_id, {action: 'reject'});
			expect((await g.submit(applicant)).json).toMatchObject({
				code: 'SOVERIX_APPLICATION_TOO_EARLY',
				retry_at: expect.any(String),
			});
			await g.saved({cooldown_days: 0});
			await g.apply(applicant);
		});

		test('is for chosen people only', async () => {
			const [byName, byRole, nobody] = g.members as [TestAccount, TestAccount, TestAccount];
			const role = await createRole(harness, g.owner.token, g.guildId, {name: 'Jury'});
			await addMemberRole(harness, g.owner.token, g.guildId, byRole.userId, role.id);
			await g.apply();
			expect((await g.list(byName)).response.status).toBe(403);
			await g.saved({reviewer_role_ids: [role.id], reviewer_user_ids: [byName.userId]});
			for (const reviewer of [byName, byRole]) {
				expect((await listed(reviewer)).open).toBe(1);
				expect((await g.own(reviewer)).reviews).toEqual([{guild_id: g.guildId, open: 1}]);
			}
			expect((await g.list(nobody)).response.status).toBe(403);
			expect((await g.own(nobody)).reviews).toEqual([]);
			await removeMemberRole(harness, g.owner.token, g.guildId, byRole.userId, role.id);
			expect((await g.list(byRole)).response.status).toBe(403);
			await leaveGuild(harness, byName.token, g.guildId);
			expect((await g.list(byName)).response.ok).toBe(false);
		});

		test('new reviewers see open ones, but nothing that was decided before', async () => {
			const [byName, byRole] = g.members as [TestAccount, TestAccount];
			const role = await createRole(harness, g.owner.token, g.guildId, {name: 'Jury'});
			const reject = async () => {
				const {applicant, application} = await g.apply();
				await decided(g.owner, applicant, application.application_id, {action: 'reject'});
				pass(1000);
				return applicant.userId;
			};
			const first = await reject();
			await g.saved({reviewer_role_ids: [role.id], reviewer_user_ids: [byName.userId]});
			pass(1000);
			const second = await reject();
			// The role was chosen earlier, but this member gets it only now.
			await addMemberRole(harness, g.owner.token, g.guildId, byRole.userId, role.id);
			pass(1000);
			const third = await reject();
			const open = (await g.apply()).applicant.userId;
			expect((await idsIn(g.owner, 'rejected')).sort()).toEqual([first, second, third].sort());
			expect((await idsIn(byName, 'rejected')).sort()).toEqual([second, third].sort());
			expect(await idsIn(byRole, 'rejected')).toEqual([third]);
			for (const reviewer of [byName, byRole]) expect(await idsIn(reviewer)).toEqual([open]);
			// Taken away and given again: from then on.
			await removeMemberRole(harness, g.owner.token, g.guildId, byRole.userId, role.id);
			pass(1000);
			await addMemberRole(harness, g.owner.token, g.guildId, byRole.userId, role.id);
			expect(await idsIn(byRole, 'rejected')).toEqual([]);
			// Saving the settings again does not start the time of anybody again.
			await g.saved({reviewer_role_ids: [role.id], reviewer_user_ids: [byName.userId], cooldown_days: 3});
			expect(await idsIn(byName, 'rejected')).toHaveLength(2);
		});

		test('goes page by page', async () => {
			const {applicant} = await g.apply();
			const row = (await g.rowOf(applicant))!;
			for (let index = 0; index < 30; index++) {
				const created = new Date(row.created_at.getTime() + index);
				await applications.create({...row, user_id: createUserID(BigInt(index + 1)), created_at: created}, []);
			}
			const first = await listed(g.owner);
			expect(first.applications).toHaveLength(25);
			const second = await g.as(g.owner).get(`${g.base}?list=open&after=${first.next}`).execute();
			expect(second.applications).toHaveLength(6);
			expect(second.next).toBeNull();
			const seen = [...first.applications, ...second.applications].map(({applicant: {user_id: id}}) => id);
			expect(new Set(seen).size).toBe(31);
		});

		test('stops while the instance has them turned off', async () => {
			const {applicant} = await g.apply();
			await applications.setEnabled(false);
			expect(await codeOf(g.list(g.owner))).toBe('SOVERIX_APPLICATIONS_DISABLED');
			expect(await g.own(applicant)).toMatchObject({enabled: false, applications: [{status: 'open'}]});
			await g.as(applicant).delete(`/users/@me/soverix-applications/${g.guildId}`).execute();
		});
	});

	describe('time', () => {
		beforeEach(async () => {
			await g.turnOn();
		});

		test('nobody decides: closed after 60 days, without the answers, and they can apply again', async () => {
			const {applicant, application} = await g.apply();
			await tick(59 * DAY);
			expect((await g.rowOf(applicant))?.status).toBe('open');
			// Also while the instance has them turned off.
			await applications.setEnabled(false);
			expect(await hasSoverixApplicationWork()).toBe(false);
			pass(DAY + 60_000);
			expect(await hasSoverixApplicationWork()).toBe(true);
			await tick();
			expect((await g.own(applicant)).applications[0]).toMatchObject({status: 'expired', answers: null});
			const dm = await message(applicant, application.application_id, 'expired');
			expect(dm).toContain('60 days');
			expect(dm).toContain(`/apply/${g.guildId}`);
			await applications.setEnabled(true);
			await g.apply(applicant, {invite: null});
		});

		test('a rejected one goes away after 30 days, but the waiting time stays', async () => {
			await g.saved({cooldown_days: 60});
			const {applicant, application} = await g.apply();
			await decided(g.owner, applicant, application.application_id, {action: 'reject', reason: 'No'});
			await tick(31 * DAY);
			expect(await g.rowOf(applicant)).toMatchObject({status: 'rejected', reason: null, decided_by: null});
			expect((await listed(g.owner, 'rejected')).applications[0]?.answers ?? null).toBeNull();
			expect(await codeOf(g.submit(applicant))).toBe('SOVERIX_APPLICATION_TOO_EARLY');
			await tick(30 * DAY);
			expect(await g.rowOf(applicant)).toBeNull();
			await g.apply(applicant);
		});

		test('an accepted one goes away after 90 days, and an unused one ends after 30', async () => {
			const {applicant, application} = await g.apply();
			await decided(g.owner, applicant, application.application_id, {action: 'accept'});
			await tick(89 * DAY);
			expect(await g.rowOf(applicant)).not.toBeNull();
			await tick(2 * DAY);
			expect(await g.rowOf(applicant)).toBeNull();
			expect(await g.isMember(applicant)).toBe(true);
			expect((await g.own(applicant)).applications).toEqual([]);
			const other = await g.apply();
			await applications.change((await g.rowOf(other.applicant))!, {
				status: 'approved',
				until: new Date(Date.now() + 30 * DAY),
			});
			await tick(31 * DAY);
			expect((await g.rowOf(other.applicant))?.status).toBe('expired');
		});
	});

	describe('messages to the community', () => {
		test('one for many applications, with names and without answers', async () => {
			const log = await createChannel(harness, g.owner.token, g.guildId, 'log');
			await g.turnOn({channel_id: log.id});
			const names: Array<string> = [];
			for (let index = 0; index < 7; index++) {
				names.push((await getUserRepository().findUnique(uid((await g.apply()).applicant)))!.username);
			}
			const {channelService} = createTestGuildStack();
			await runSoverixApplicationNews(channelService, g.guildId);
			const messages = await getMessages(harness, g.owner.token, log.id);
			const text = messages.map(({content}) => content).join('\n');
			expect(text).toContain(`/channels/${g.guildId}/applications`);
			expect(text).not.toContain('Because.');
			expect(names.some((name) => text.includes(name.replaceAll('_', '\\_')) || text.includes(name))).toBe(true);
			expect(await runSoverixApplicationNews(channelService, g.guildId)).toBe(false);
		});
	});

	describe('data', () => {
		test('the export has the reason also when it was not shared, and not who decided', async () => {
			await g.turnOn();
			const {applicant, application} = await g.apply();
			await decided(g.owner, applicant, application.application_id, {action: 'reject', reason: 'Too new'});
			const files = await collectSoverixUserData(uid(applicant));
			const file = files.find(({name}) => name === 'soverix/applications.json')!;
			expect(file.data).toEqual([
				expect.objectContaining({status: 'rejected', reason: 'Too new', answers: [{...WHY, answer: 'Because.'}]}),
			]);
			expect(JSON.stringify(file.data)).not.toContain(g.owner.userId);
		});

		test('goes away with the account, and a reviewer who deletes theirs is not named any more', async () => {
			const [reviewer] = g.members as [TestAccount];
			await g.turnOn({reviewer_user_ids: [reviewer.userId]});
			const {applicant, application} = await g.apply();
			await decided(reviewer, applicant, application.application_id, {action: 'reject'});
			await deleteSoverixApplicationData(uid(reviewer));
			expect((await listed(g.owner, 'rejected')).applications[0]!.decided_by).toEqual({
				user_id: DELETED_USER_ID.toString(),
				user: null,
			});
			await deleteSoverixApplicationData(uid(applicant));
			expect(await g.rowOf(applicant)).toBeNull();
			expect(await applications.listByUser(uid(applicant))).toEqual([]);
		});

		test('goes away with the community', async () => {
			await g.turnOn();
			const {applicant} = await g.apply();
			await applications.noteReviewerRole(g.gid, uid(g.owner), createRoleID(5n));
			await onSoverixApplicationGuildDeleted(g.gid);
			expect(await g.rowOf(applicant)).toBeNull();
			expect(await applications.getGuild(g.gid)).toBeNull();
			expect(await applications.listByUser(uid(applicant))).toEqual([]);
			expect((await applications.listReviewerRoles(g.gid, uid(g.owner))).size).toBe(0);
		});
	});
});
