// SPDX-License-Identifier: AGPL-3.0-or-later

import {createApplicationID, createUserID, type UserID} from '@app/api/BrandedTypes';
import {isSyntheticUserId, SYSTEM_USER_ID} from '@app/api/constants/Core';
import {Logger} from '@app/api/Logger';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import {getApplicationRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import type {Application} from '@app/api/models/Application';
import type {User} from '@app/api/models/User';
import {automationSenderError} from '@app/api/soverix_automation/SoverixAutomationErrors';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {isAccountLimited} from '@app/api/user/AccountLimit';
import {isAccountClosed, isAccountDisabled} from '@app/api/user/UserHelpers';
import type {
	SoverixAutomationSender,
	SoverixAutomationSenderProblem,
	SoverixAutomationSenderState,
} from '@fluxer/schema/src/domains/guild/SoverixAutomationSchemas';

/*
 * The account that the automation writes with, chosen by staff in the Admin Panel: a bot marked as a system account.
 * Without one, or when something is wrong with it, the system account of the instance writes. The audit log and the
 * timeouts always belong to the system account. Nothing here needs the token of the bot, so it has none.
 */

function findProblem(user: User | null): SoverixAutomationSenderProblem | null {
	if (!user) return 'missing';
	if (isAccountClosed(user) || user.pendingDeletionAt !== null) return 'deleted';
	if (isAccountDisabled(user) || isAccountLimited(user) || user.contentHiddenSince !== null) return 'disabled';
	return user.isBot && user.isSystem ? null : 'not_system';
}

async function findApplication(userId: UserID): Promise<Application | null> {
	const application = await getApplicationRepository().getApplication(createApplicationID(BigInt(userId)));
	return application?.botUserId === userId ? application : null;
}

async function findSender(): Promise<User | null> {
	const userId = await automation.getSenderId();
	if (userId === null) return null;
	const user = await getUserRepository().findUnique(userId);
	return findProblem(user) === null ? user : null;
}

/** Who writes the next message. Never throws: a broken sender must not stop the messages. */
export async function resolveSoverixSenderId(): Promise<UserID> {
	try {
		return (await findSender())?.id ?? SYSTEM_USER_ID;
	} catch (error) {
		Logger.error({error}, 'Could not look up the sender of the automation');
		return SYSTEM_USER_ID;
	}
}

/** For the clients: they put the tag on this account only. null: the system account writes. */
export async function getSoverixSender(): Promise<SoverixAutomationSender | null> {
	const user = await findSender();
	return user && {id: user.id.toString(), name: user.globalName ?? user.username};
}

/** Nobody reads what is written to the sender, so nobody can write to it. */
export async function isSoverixSender(user: User): Promise<boolean> {
	return user.isBot && user.isSystem && (await automation.getSenderId()) === user.id;
}

export async function getSoverixSenderState(): Promise<SoverixAutomationSenderState | null> {
	const userId = await automation.getSenderId();
	if (userId === null) return null;
	const [user, application] = await Promise.all([getUserRepository().findUnique(userId), findApplication(userId)]);
	return {
		id: userId.toString(),
		name: user ? (user.globalName ?? user.username) : null,
		problem: findProblem(user),
		has_token: Boolean(application?.botTokenHash),
	};
}

async function revokeToken(application: Application): Promise<void> {
	const row = application.toRow();
	await getApplicationRepository().upsertApplication(
		{...row, bot_token_hash: null, bot_token_preview: null, bot_token_created_at: null},
		row,
	);
	await getGatewayService().terminateAllSessionsForUser({userId: application.botUserId!});
}

/** The token goes first: when that fails, the account does not become the sender. */
export async function setSoverixSender(id: bigint | null): Promise<void> {
	if (id === null) return await automation.setSenderId(null);
	const userId = createUserID(id);
	const user = isSyntheticUserId(userId) ? null : await getUserRepository().findUnique(userId);
	const problem = findProblem(user);
	if (problem) throw automationSenderError(problem);
	const application = await findApplication(userId);
	if (!application) throw automationSenderError('missing');
	await revokeToken(application);
	await automation.setSenderId(userId);
}
