// SPDX-License-Identifier: AGPL-3.0-or-later

import {createMessageID, type UserID} from '@app/api/BrandedTypes';
import type {ChannelService} from '@app/api/channel/services/ChannelService';
import {incrementDmMentionCounts} from '@app/api/channel/services/message/ReadStateHelpers';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import type {UserCacheService} from '@app/api/infrastructure/UserCacheService';
import {Logger} from '@app/api/Logger';
import {createRequestCache} from '@app/api/middleware/RequestCacheMiddleware';
import {getSnowflakeService} from '@app/api/middleware/ServiceRegistry';
import {resolveSoverixSenderId} from '@app/api/soverix_automation/SoverixAutomationSenderAccount';
import type {UserRepository} from '@app/api/user/repositories/UserRepository';
import {systemDmsHidden} from '@app/api/user/services/SystemDmMessage';
import type {UserChannelService} from '@app/api/user/services/UserChannelService';
import {MessageTypes} from '@fluxer/constants/src/ChannelConstants';
import {RelationshipTypes} from '@fluxer/constants/src/UserConstants';

/*
 * A direct message of the automation. It goes the way of the system messages and not of the bots: the privacy settings
 * of the member, the filters and the phrase bans do not stop it. The bot itself cannot do this through the API.
 */

export interface SoverixDmDeps {
	channelService: ChannelService;
	userChannelService: Pick<UserChannelService, 'ensureDmOpenForBothUsers'>;
	userCacheService: UserCacheService;
	userRepository: UserRepository;
	readStateService: Parameters<typeof incrementDmMentionCounts>[0]['readStateService'];
}

/** For the tasks of the worker. */
export async function sendSoverixDmFromWorker(recipientId: UserID, content: string): Promise<boolean> {
	const {getWorkerDependencies} = await import('@app/api/worker/WorkerContext');
	const {UserChannelService} = await import('@app/api/user/services/UserChannelService');
	const deps = getWorkerDependencies();
	const {channelService, userCacheService, userRepository, readStateService} = deps;
	const userChannelService = new UserChannelService(
		userRepository,
		channelService,
		deps.channelRepository,
		deps.gatewayService,
		deps.snowflakeService,
		deps.userPermissionUtils,
		deps.limitConfigService,
	);
	return await sendSoverixDm(
		{channelService, userChannelService, userCacheService, userRepository, readStateService},
		recipientId,
		content,
	);
}

/** A system account cannot be blocked, but the bot could be before it became one. Its message would stay hidden. */
async function chooseSender(users: UserRepository, recipientId: UserID): Promise<UserID> {
	const senderId = await resolveSoverixSenderId();
	if (senderId === SYSTEM_USER_ID) return senderId;
	const blocked = await users.getRelationship(recipientId, senderId, RelationshipTypes.BLOCKED);
	return blocked ? SYSTEM_USER_ID : senderId;
}

/** False when it could not be sent. */
export async function sendSoverixDm(deps: SoverixDmDeps, recipientId: UserID, content: string): Promise<boolean> {
	if (await systemDmsHidden()) return false;
	const {channelService, userChannelService, userCacheService, userRepository, readStateService} = deps;
	const requestCache = createRequestCache();
	try {
		const senderId = await chooseSender(userRepository, recipientId);
		const [sender, recipient] = await Promise.all([
			userRepository.findUniqueAssert(senderId),
			userRepository.findUniqueAssert(recipientId),
		]);
		const channel = await userChannelService.ensureDmOpenForBothUsers({
			userId: senderId,
			recipientId,
			userCacheService,
			requestCache,
		});
		const messageId = createMessageID(await getSnowflakeService().generateForChannel(channel.id));
		await channelService.messages.send.sendSystemMessage({
			channel,
			messageId,
			authorId: senderId,
			type: MessageTypes.DEFAULT,
			content,
			mentionUserIds: [],
		});
		// The message is there already: a lost badge is no reason to call it unsent.
		await incrementDmMentionCounts({
			readStateService,
			userRepository,
			user: sender,
			recipients: [recipient],
			channelId: channel.id,
			messageId,
		}).catch((error) => Logger.warn({error}, 'Could not count a message of the automation as unread'));
		return true;
	} catch (error) {
		Logger.warn({recipientId: recipientId.toString(), error}, 'Failed to send a message of the automation');
		return false;
	} finally {
		requestCache.clear();
	}
}
