// SPDX-License-Identifier: AGPL-3.0-or-later

import {createChannelID, createGuildID, createMessageID, type GuildID, type MessageID} from '@app/api/BrandedTypes';
import type {ChannelService} from '@app/api/channel/services/ChannelService';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {getChannelRepository, getGuildAuditLogService, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import type {User} from '@app/api/models/User';
import {
	findSoverixAutomationChannel,
	findSoverixGuildChannel,
} from '@app/api/soverix_automation/SoverixAutomationChannels';
import {automationChannelUnavailableError} from '@app/api/soverix_automation/SoverixAutomationErrors';
import {
	renderSoverixAutomationMessage,
	sendSoverixAutomationMessage,
} from '@app/api/soverix_automation/SoverixAutomationSender';
import {assertSoverixAutomationModuleAllowed} from '@app/api/soverix_automation/SoverixAutomationService';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {soverixAutomationAuditKey} from '@fluxer/constants/src/SoverixAutomationConstants';
import {UnknownMessageError} from '@fluxer/errors/src/domains/channel/UnknownMessageError';
import type {
	SoverixAutomationTestRequest,
	SoverixAutomationTestResponse,
} from '@fluxer/schema/src/domains/guild/SoverixAutomationSchemas';

/*
 * The test button of the settings: a real message of the automation, as if the caller had just joined or left.
 * The same rules apply as for a saved text. Only the messages noted here can be taken back through the API.
 */

const TEST_TTL_SECONDS = 24 * 60 * 60;
const testKey = (guildId: GuildID, messageId: MessageID) => `svx:auto:test:${guildId}:${messageId}`;
const NOTHING = {enabled: false, channel_id: null, text: ''};

export async function sendSoverixAutomationTest(
	channelService: ChannelService,
	guildId: GuildID,
	user: User,
	request: SoverixAutomationTestRequest,
): Promise<SoverixAutomationTestResponse> {
	const {module, text} = request;
	const channel_id = request.channel_id?.toString() ?? null;
	await assertSoverixAutomationModuleAllowed(guildId, user.id, module, NOTHING, {enabled: true, channel_id, text});
	const channelId = createChannelID(BigInt(channel_id!));
	const [guild, channel] = await Promise.all([
		getGuildRepository().findUnique(guildId),
		findSoverixAutomationChannel(guildId, channelId),
	]);
	if (!guild || !channel) throw automationChannelUnavailableError(module);
	const rendered = renderSoverixAutomationMessage(guild, user, module, channelId, text);
	// The text goes out under the name of the automation, so the audit log shows who sent it.
	await getGuildAuditLogService().record({
		guildId,
		userId: user.id,
		action: AuditLogActionType.GUILD_UPDATE,
		targetId: guildId,
		changes: [{key: soverixAutomationAuditKey(module, 'test'), new_value: text}],
	});
	const message = await sendSoverixAutomationMessage(channelService, {channel, ...rendered});
	await getKVClient().setex(testKey(guildId, message.id), TEST_TTL_SECONDS, channelId.toString());
	return {message_id: message.id.toString()};
}

export async function deleteSoverixAutomationTest(
	channelService: ChannelService,
	guildIdValue: bigint,
	messageIdValue: bigint,
): Promise<void> {
	const guildId = createGuildID(guildIdValue);
	const messageId = createMessageID(messageIdValue);
	const key = testKey(guildId, messageId);
	const noted = await getKVClient().get(key);
	if (!noted) throw new UnknownMessageError();
	const channelId = createChannelID(BigInt(noted));
	const channel = await findSoverixGuildChannel(guildId, channelId);
	const message = channel && (await getChannelRepository().messages.getMessage(channelId, messageId));
	// A moderator may have deleted it in the channel already. The note proves that this is ours, whoever sent it then.
	if (channel && message && message.authorId !== null) {
		await channelService.messages.deletion.deleteSystemGuildMessage(channel, message, message.authorId);
	}
	await getKVClient().del(key);
}
