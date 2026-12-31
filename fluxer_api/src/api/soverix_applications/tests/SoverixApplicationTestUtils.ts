// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createGuildID, createUserID} from '@app/api/BrandedTypes';
import {createChannel, createChannelInvite, setupTestGuildWithMembers} from '@app/api/guild/tests/GuildTestUtils';
import {getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {soverixApplicationRepository as applications} from '@app/api/soverix_applications/SoverixApplicationRepository';
import type {ApiTestHarness} from '@app/api/test/ApiTestHarness';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import type {
	SoverixApplicationDecisionBody,
	SoverixApplicationForm,
	SoverixApplicationSettingsBody,
	SoverixApplicationSettingsResponse,
	SoverixApplicationSubmitBody,
	SoverixOwnApplication,
	SoverixOwnApplicationsResponse,
	SoverixQuestion,
} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';
import {expect} from 'vitest';

export const WHY: SoverixQuestion = {id: 'why', type: 'long', text: 'Why us?', required: true, options: []};
export const uid = ({userId}: TestAccount) => createUserID(BigInt(userId));
export const codeOf = async (result: Promise<{json: unknown}>) => ((await result).json as {code?: string}).code;

/** A community that takes applications, and what people do there. */
export async function createSoverixApplicationGuild(harness: ApiTestHarness, members = 1) {
	await applications.setEnabled(true);
	const setup = await setupTestGuildWithMembers(harness, members);
	const {owner} = setup;
	const guildId = setup.guild.id;
	const gid = createGuildID(BigInt(guildId));
	const channelId = (await createChannel(harness, owner.token, guildId, 'lobby')).id;
	const invite = (await createChannelInvite(harness, owner.token, channelId)).code;
	const base = `/guilds/${guildId}/soverix-applications`;
	const as = (account: TestAccount) => createBuilder<any>(harness, account.token);

	const save = (body: SoverixApplicationSettingsBody, account = owner) =>
		as(account).put(`${base}/settings`).body(body).executeRaw();
	const saved = async (body: SoverixApplicationSettingsBody, account = owner) => {
		const {response, json, text} = await save(body, account);
		expect(response.status, text).toBe(200);
		return json as SoverixApplicationSettingsResponse;
	};
	const form = async (account: TestAccount, query = `invite=${invite}`) =>
		(await as(account).get(`/soverix/applications/form?${query}`).execute()) as SoverixApplicationForm;
	const submit = (account: TestAccount, body: Partial<SoverixApplicationSubmitBody> = {}) =>
		as(account)
			.post('/soverix/applications')
			.body({
				invite,
				guild_id: guildId,
				form_version: 1,
				rules_version: null,
				answers: [{id: 'why', answer: 'Because.'}],
				...body,
			})
			.executeRaw();
	const apply = async (account?: TestAccount, body: Partial<SoverixApplicationSubmitBody> = {}) => {
		const applicant = account ?? (await createTestAccount(harness));
		const {response, json, text} = await submit(applicant, body);
		expect(response.status, text).toBe(200);
		return {applicant, application: json as SoverixOwnApplication};
	};
	const decide = (
		reviewer: TestAccount,
		applicant: TestAccount,
		applicationId: string,
		body: Omit<SoverixApplicationDecisionBody, 'application_id'>,
	) =>
		as(reviewer)
			.post(`${base}/${applicant.userId}/decision`)
			.body({application_id: applicationId, ...body})
			.executeRaw();
	const own = async (account: TestAccount) =>
		(await as(account).get('/users/@me/soverix-applications').execute()) as SoverixOwnApplicationsResponse;
	const list = (reviewer: TestAccount, name: 'open' | 'accepted' | 'rejected' = 'open') =>
		as(reviewer).get(`${base}?list=${name}`).executeRaw();
	const isMember = async (account: Pick<TestAccount, 'userId'>) =>
		(await getGuildRepository().getMember(gid, createUserID(BigInt(account.userId)))) !== null;
	const rowOf = (account: TestAccount) => applications.get(gid, uid(account));
	return {
		...setup,
		guildId,
		gid,
		channelId,
		invite,
		base,
		as,
		save,
		saved,
		form,
		submit,
		apply,
		decide,
		own,
		list,
		isMember,
		rowOf,
		turnOn: (body: SoverixApplicationSettingsBody = {}) => saved({enabled: true, questions: [WHY], ...body}),
	};
}

export type SoverixApplicationTestGuild = Awaited<ReturnType<typeof createSoverixApplicationGuild>>;
