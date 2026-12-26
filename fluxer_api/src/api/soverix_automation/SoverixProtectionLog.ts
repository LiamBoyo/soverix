// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID} from '@app/api/BrandedTypes';
import type {ChannelService} from '@app/api/channel/services/ChannelService';
import {sendSoverixAutomationMessage} from '@app/api/soverix_automation/SoverixAutomationSender';
import {
	soverixProtectionRepository as protections,
	soverixProtectionSettings,
} from '@app/api/soverix_automation/SoverixProtectionRepository';
import {readSoverixWave} from '@app/api/soverix_automation/SoverixProtectionSpam';
import {
	describeSoverixMessageLink,
	describeSoverixSanction,
	describeSoverixWarnings,
	isSoverixTextBanned,
	openSoverixLog,
	SOVERIX_LOG_TEXTS,
	toSoverixLogCode,
} from '@app/api/soverix_automation/SoverixWordFilterLog';
import type {SoverixProtectionRule} from '@fluxer/constants/src/SoverixProtectionConstants';
import type {SoverixWordFilterAction} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {SoverixWordFilterOutcome} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';

/*
 * The worker writes the log. The text of the message is never in the job or in the log. A site or an invite is shown
 * as code, so nobody opens it by accident, and it is left out where @everyone can read the log: the log must not
 * advertise what the community stops.
 */

export interface SoverixProtectionLogPayload {
	guild_id: string;
	channel_id: string;
	user_id: string;
	/** The message to link to, when there is one. */
	message_id: string | null;
	rule: SoverixProtectionRule;
	action: SoverixWordFilterAction;
	/** The site or the invite. */
	detail: string | null;
	edited: boolean;
	outcome: SoverixWordFilterOutcome | null;
	/** The id of the wave: one entry for many messages. */
	wave: string | null;
	/** More matches of this member are left out for a minute. */
	last: boolean;
}

const MAX_CHANNELS = 5;

const TEXTS = {
	en: {
		title: 'Message protection',
		channels: 'Channels',
		link: 'Link',
		flood: 'too many messages',
		repeat: 'repeated message',
		mentions: 'too many mentions',
		invites: 'invite to another community',
		pages: 'link that is not allowed',
		blocked: (count: number) => (count === 1 ? '1 message blocked' : `${count} messages blocked`),
		logged: (count: number) => (count === 1 ? '1 message, only logged' : `${count} messages, only logged`),
	},
	hu: {
		title: 'Üzenetvédelem',
		channels: 'Csatornák',
		link: 'Link',
		flood: 'üzenetözön',
		repeat: 'ismételt üzenet',
		mentions: 'tömeges említés',
		invites: 'másik közösség meghívója',
		pages: 'nem engedélyezett link',
		blocked: (count: number) => `${count} üzenet blokkolva`,
		logged: (count: number) => `${count} üzenet, csak naplózva`,
	},
} as const;

export async function sendSoverixProtectionLog(
	channelService: ChannelService,
	payload: SoverixProtectionLogPayload,
): Promise<boolean> {
	const guildId = createGuildID(BigInt(payload.guild_id));
	const row = await protections.get(guildId);
	const {log_channel_id: logChannelId, enabled} = soverixProtectionSettings(row);
	if (!row || !enabled || !logChannelId) return false;
	const log = await openSoverixLog(guildId, payload, logChannelId, row.updated_by);
	if (!log) return false;
	const {logChannel, member, language, isPublic} = log;
	const texts = TEXTS[language];
	const common = SOVERIX_LOG_TEXTS[language];
	const {rule, action, edited, detail} = payload;
	const wave = payload.wave ? await readSoverixWave(payload.wave) : null;
	const outcome = wave ? wave.outcome : payload.outcome;
	const channelIds = wave && wave.channelIds.length > 0 ? wave.channelIds : [payload.channel_id];
	const more = channelIds.length > MAX_CHANNELS ? ` +${channelIds.length - MAX_CHANNELS}` : '';
	const channels = channelIds
		.slice(0, MAX_CHANNELS)
		.map((id) => `<#${id}>`)
		.join(', ');
	const shown = detail && !isPublic && !isSoverixTextBanned(`https://${detail}`, guildId, logChannel.id);
	let done: string = edited ? common.blockEdit : common.block;
	if (action === 'log') done = common.log;
	if (wave) done = (action === 'log' ? texts.logged : texts.blocked)(wave.count);
	const lines = [
		`**${texts.title}** · ${member}`,
		`${channelIds.length > 1 ? texts.channels : common.channel}: ${channels}${more}`,
		`${common.rule}: ${texts[rule]}`,
		...(shown ? [`${texts.link}: ${toSoverixLogCode(detail)}`] : []),
		`${common.action}: ${describeSoverixSanction(common, done, outcome)}`,
		...describeSoverixWarnings(common, outcome),
		...(await describeSoverixMessageLink(common, payload)),
	];
	if (payload.last) lines.push(common.last);
	await sendSoverixAutomationMessage(channelService, {
		channel: logChannel,
		content: lines.join('\n'),
		mentionUserIds: [],
	});
	return true;
}

export const soverixProtectionLogTask: WorkerTaskHandler = async (payload) => {
	const {getWorkerDependencies} = await import('@app/api/worker/WorkerContext');
	await sendSoverixProtectionLog(
		getWorkerDependencies().channelService,
		payload as unknown as SoverixProtectionLogPayload,
	);
};
