// SPDX-License-Identifier: AGPL-3.0-or-later

import {createUserID, type UserID} from '@app/api/BrandedTypes';
import {createTestBotAccount} from '@app/api/bot/tests/BotTestUtils';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import {getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {setSoverixSender} from '@app/api/soverix_automation/SoverixAutomationSenderAccount';
import type {ApiTestHarness} from '@app/api/test/ApiTestHarness';

/** Every message of the automation has to work the same way with both. */
export const SOVERIX_SENDERS = ['the system account', 'Sovi'] as const;
export type SoverixTestSender = (typeof SOVERIX_SENDERS)[number];

export async function createSystemBot(harness: ApiTestHarness) {
	const bot = await createTestBotAccount(harness, {appName: 'Sovi'});
	const id = createUserID(BigInt(bot.botUserId));
	await getUserRepository().patchUpsert(id, {system: true});
	return {...bot, id};
}

/** Returns the author that the messages must have. */
export async function useSoverixSender(harness: ApiTestHarness, sender: SoverixTestSender): Promise<UserID> {
	if (sender === 'the system account') return SYSTEM_USER_ID;
	const {id} = await createSystemBot(harness);
	await setSoverixSender(id);
	return id;
}
