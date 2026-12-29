// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createUserID} from '@app/api/BrandedTypes';
import {getInstanceConfigRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {HTTP_STATUS} from '@app/api/test/TestConstants';
import {createBuilder, createBuilderWithoutAuth} from '@app/api/test/TestRequestBuilder';
import {DateOfBirthPolicies} from '@fluxer/constants/src/AccountConfigConstants';
import {APIErrorCodes} from '@fluxer/constants/src/ApiErrorCodes';
import type {SoverixBirthdayResponse} from '@fluxer/schema/src/domains/user/SoverixBirthdaySchemas';
import {afterAll, beforeAll, beforeEach, describe, expect, test} from 'vitest';

const PATH = '/users/@me/soverix-birthday';

describe('Soverix birthday setting', () => {
	let harness: ApiTestHarness;
	let account: TestAccount;

	const usePolicy = (policy: (typeof DateOfBirthPolicies)[keyof typeof DateOfBirthPolicies]) =>
		getInstanceConfigRepository().updateAccountsConfig({date_of_birth: policy});
	const read = () => createBuilder<SoverixBirthdayResponse>(harness, account.token).get(PATH).execute();
	const set = (value: string) =>
		createBuilder(harness, account.token).put('/users/@me/date-of-birth').body({date_of_birth: value});

	beforeAll(async () => {
		harness = await createApiTestHarness();
	});
	beforeEach(async () => {
		await harness.reset();
		account = await createTestAccount(harness);
		const user = await getUserRepository().findUniqueAssert(createUserID(BigInt(account.userId)));
		await getUserRepository().patchUpsert(user.id, {date_of_birth: null}, user.toRow());
		await usePolicy(DateOfBirthPolicies.ASK);
	});
	afterAll(async () => {
		await harness?.shutdown();
	});

	test('someone who skipped the step can still give the date, once', async () => {
		await createBuilder(harness, account.token).post('/users/@me/date-of-birth/skip').body({}).execute();
		expect(await read()).toEqual({date_of_birth: null, can_set: true});
		await set('2001-03-04').expect(HTTP_STATUS.OK).execute();
		expect(await read()).toEqual({date_of_birth: '2001-03-04', can_set: false});
		await set('1999-03-04').expect(HTTP_STATUS.CONFLICT, APIErrorCodes.DATE_OF_BIRTH_ALREADY_SET).execute();
		expect(await read()).toEqual({date_of_birth: '2001-03-04', can_set: false});
	});

	test('nothing can be given while the instance does not ask, but a stored date still shows', async () => {
		await set('2001-03-04').execute();
		await usePolicy(DateOfBirthPolicies.OFF);
		expect(await read()).toEqual({date_of_birth: '2001-03-04', can_set: false});
		const user = await getUserRepository().findUniqueAssert(createUserID(BigInt(account.userId)));
		await getUserRepository().patchUpsert(user.id, {date_of_birth: null}, user.toRow());
		expect(await read()).toEqual({date_of_birth: null, can_set: false});
	});

	test('only the signed-in user reads it, and the user object does not carry it', async () => {
		await set('2001-03-04').execute();
		await createBuilderWithoutAuth(harness).get(PATH).expect(HTTP_STATUS.UNAUTHORIZED).execute();
		const me = await createBuilder<Record<string, unknown>>(harness, account.token).get('/users/@me').execute();
		expect(me).not.toHaveProperty('date_of_birth');
		expect(JSON.stringify(me)).not.toContain('2001-03-04');
	});
});
