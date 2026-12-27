// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	type ChannelID,
	createChannelID,
	createGuildID,
	createMessageID,
	createUserID,
	type GuildID,
	type MessageID,
	type UserID,
} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import type {ChannelService} from '@app/api/channel/services/ChannelService';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import {contentModerationService} from '@app/api/infrastructure/ContentModerationService';
import {getChannelRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import type {User} from '@app/api/models/User';
import {
	canEveryoneViewSoverixChannel,
	findSoverixAutomationChannel,
	getSoverixEveryonePermissions,
} from '@app/api/soverix_automation/SoverixAutomationChannels';
import {sendSoverixAutomationMessage} from '@app/api/soverix_automation/SoverixAutomationSender';
import {
	soverixWordFilterSettings,
	soverixWordFilterRepository as wordFilters,
} from '@app/api/soverix_automation/SoverixWordFilterRepository';
import {escapeSoverixAutomationName} from '@fluxer/constants/src/SoverixAutomationConstants';
import {
	type SoverixWordFilterAction,
	type SoverixWordFilterMode,
	type SoverixWordFilterPlace,
	splitSoverixMinutes,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {SoverixWordFilterOutcome} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';

/*
 * The worker writes the log. The text of the message is never in the job or in the log, only the word that broke the
 * rule. It is masked when the community asks for that, when @everyone can read the log channel, or when the phrase bans
 * of the instance forbid the word. System messages go through neither filter, so an entry is never lost.
 */

export interface SoverixWordFilterLogPayload {
	guild_id: string;
	/** null: a nickname. */
	channel_id: string | null;
	/** The id of the webhook, when it was one. */
	user_id: string;
	/** Missing: a message of a member. */
	place?: SoverixWordFilterPlace;
	webhook_name?: string;
	/** The message to link to, when there is one. */
	message_id: string | null;
	/** Masked. */
	rule: string;
	/** Both are missing when the community wants masked words, and in a job of an older API. */
	full_rule?: string;
	/** The part of the message that broke the rule. */
	found?: string | null;
	mode: SoverixWordFilterMode;
	action: SoverixWordFilterAction;
	edited: boolean;
	/** Missing in a job of an older API. */
	outcome?: SoverixWordFilterOutcome | null;
	/** More matches of this user are left out for a minute. */
	last: boolean;
}

export const SOVERIX_LOG_TEXTS = {
	en: {
		title: 'Word filter',
		channel: 'Channel',
		rule: 'Rule',
		found: 'Found',
		action: 'Action',
		message: 'Message',
		word: 'whole word',
		prefix: 'start of a word',
		contains: 'part of a word',
		block: 'message blocked',
		blockEdit: 'edit blocked',
		blockNickname: 'nickname not changed',
		blockThread: 'title blocked',
		place: 'Where',
		nickname: 'nickname',
		thread: 'title of a thread or post',
		webhook: 'webhook',
		log: 'only logged',
		warning: 'Warning',
		timeout: 'timeout',
		kept: 'timeout not needed, a longer one is running',
		protected: 'no timeout, the owner and administrators are never timed out',
		failed: 'the timeout failed',
		minute: 'min',
		hour: 'h',
		day: 'd',
		last: 'More matches of this member are not logged for a minute.',
	},
	hu: {
		title: 'Szófigyelő',
		channel: 'Csatorna',
		rule: 'Szabály',
		found: 'Találat',
		action: 'Intézkedés',
		message: 'Üzenet',
		word: 'pontos szó',
		prefix: 'szó eleje',
		contains: 'részszöveg',
		block: 'üzenet blokkolva',
		blockEdit: 'szerkesztés blokkolva',
		blockNickname: 'a becenév nem változott',
		blockThread: 'cím blokkolva',
		place: 'Hol',
		nickname: 'becenév',
		thread: 'szál vagy poszt címe',
		webhook: 'webhook',
		log: 'csak naplózva',
		warning: 'Figyelmeztetés',
		timeout: 'ideiglenes korlátozás',
		kept: 'már hosszabb ideiglenes korlátozás alatt áll',
		protected: 'nincs korlátozás, mert tulajdonosra és adminisztrátorra nem alkalmazható',
		failed: 'az ideiglenes korlátozás nem sikerült',
		minute: 'perc',
		hour: 'óra',
		day: 'nap',
		last: 'A tag további találatai egy percig nem kerülnek a naplóba.',
	},
} as const;

/** Inline code that cannot be left, with nothing in it that looks like a mention. */
export function toSoverixLogCode(text: string): string {
	const plain = text.replace(/\p{C}/gu, '').replace(/\s+/gu, ' ').replaceAll('`', "'").trim();
	return `\`${plain.replace(/[@<]/gu, '$&\u200b')}\``;
}

/** Whether the phrase bans or the link bans of the instance forbid the text. */
export function isSoverixTextBanned(text: string, guildId: GuildID, channelId: ChannelID): boolean {
	try {
		contentModerationService.scanText(text, {
			userId: SYSTEM_USER_ID,
			guildId,
			channelId,
			messageId: null,
			surface: 'message_content',
		});
		return false;
	} catch {
		return true;
	}
}

type LogTexts = (typeof SOVERIX_LOG_TEXTS)['en' | 'hu'];

/** What came of the timeout. Null: there was none. */
export function describeSoverixTimeout(
	texts: LogTexts,
	outcome: SoverixWordFilterOutcome | null | undefined,
): string | null {
	const {timeout, timeout_minutes} = outcome ?? {};
	if (!timeout) return null;
	if (timeout !== 'applied') return texts[timeout];
	if (!timeout_minutes) return null;
	const {count, unit} = splitSoverixMinutes(timeout_minutes);
	return `${texts.timeout} (${count} ${texts[unit]})`;
}

/** `done`: what happened to the message. The sanction follows it. */
export function describeSoverixSanction(
	texts: LogTexts,
	done: string,
	outcome: SoverixWordFilterOutcome | null | undefined,
): string {
	const timeout = describeSoverixTimeout(texts, outcome);
	return timeout ? `${done}, ${timeout}` : done;
}

/** `Warning: 2/3`. */
export function describeSoverixWarnings(
	texts: LogTexts,
	outcome: SoverixWordFilterOutcome | null | undefined,
): Array<string> {
	const {warnings, warning_limit: limit} = outcome ?? {};
	return warnings ? [`${texts.warning}: ${limit ? `${warnings}/${limit}` : warnings}`] : [];
}

/** A link with the name next to it. It mentions nobody. */
export function nameSoverixMember(userId: string, user: User | null): string {
	return `<@${userId}>${user ? ` (${escapeSoverixAutomationName(user.username)})` : ''}`;
}

/** Where a log entry goes, in which language, and how it names the member. Null when the log channel is gone. */
export async function openSoverixLog(
	guildId: GuildID,
	{user_id: userId}: {user_id: string},
	logChannelId: string,
	updatedBy: UserID | null,
) {
	const logChannel = await findSoverixAutomationChannel(guildId, createChannelID(BigInt(logChannelId)));
	if (!logChannel) return null;
	const users = getUserRepository();
	const [author, editor] = await Promise.all([
		users.findUnique(createUserID(BigInt(userId))),
		updatedBy ? users.findUnique(updatedBy) : null,
	]);
	return {
		logChannel,
		// The language of whoever set the filter up: a community has none of its own.
		language: editor?.locale?.startsWith('hu') ? ('hu' as const) : ('en' as const),
		member: nameSoverixMember(userId, author),
		isPublic: canEveryoneViewSoverixChannel(logChannel, guildId, await getSoverixEveryonePermissions(guildId)),
	};
}

export function describeSoverixMessageUrl(guildId: GuildID, channelId: ChannelID, messageId: MessageID): string {
	return `${Config.endpoints.webApp.replace(/\/$/u, '')}/channels/${guildId}/${channelId}/${messageId}`;
}

/** A line with the link to the message, when it exists. */
export async function describeSoverixMessageLink(
	texts: LogTexts,
	payload: {guild_id: string; channel_id: string | null; message_id: string | null},
): Promise<Array<string>> {
	if (!payload.message_id || !payload.channel_id) return [];
	const channelId = createChannelID(BigInt(payload.channel_id));
	const messageId = createMessageID(BigInt(payload.message_id));
	if (!(await getChannelRepository().messages.getMessage(channelId, messageId))) return [];
	const guildId = createGuildID(BigInt(payload.guild_id));
	return [`${texts.message}: ${describeSoverixMessageUrl(guildId, channelId, messageId)}`];
}

export async function sendSoverixWordFilterLog(
	channelService: ChannelService,
	payload: SoverixWordFilterLogPayload,
): Promise<boolean> {
	const guildId = createGuildID(BigInt(payload.guild_id));
	const row = await wordFilters.get(guildId);
	const {log_channel_id: logChannelId, log_full_words: fullWords, enabled} = soverixWordFilterSettings(row);
	if (!row || !enabled || !logChannelId) return false;
	const log = await openSoverixLog(guildId, payload, logChannelId, row.updated_by);
	if (!log) return false;
	const {logChannel, member, isPublic} = log;
	const texts = SOVERIX_LOG_TEXTS[log.language];
	const full =
		fullWords &&
		!isPublic &&
		payload.full_rule !== undefined &&
		![payload.full_rule, payload.found].some((text) => text && isSoverixTextBanned(text, guildId, logChannel.id));
	const rule = full ? payload.full_rule! : payload.rule;
	const {place} = payload;
	const names = {nickname: texts.blockNickname, thread: texts.blockThread, webhook: null};
	const done = (place && names[place]) || (payload.edited ? texts.blockEdit : texts.block);
	const who =
		place === 'webhook'
			? `${texts.webhook}: ${escapeSoverixAutomationName(payload.webhook_name ?? payload.user_id)}`
			: member;
	const lines = [
		`**${texts.title}** · ${who}`,
		...(payload.channel_id ? [`${texts.channel}: <#${payload.channel_id}>`] : []),
		...(place && place !== 'webhook' ? [`${texts.place}: ${texts[place]}`] : []),
		`${texts.rule}: ${toSoverixLogCode(rule)} (${texts[payload.mode]})`,
		...(full && payload.found ? [`${texts.found}: ${toSoverixLogCode(payload.found)}`] : []),
		`${texts.action}: ${payload.action === 'log' ? texts.log : describeSoverixSanction(texts, done, payload.outcome)}`,
		...describeSoverixWarnings(texts, payload.outcome),
		...(await describeSoverixMessageLink(texts, payload)),
	];
	if (payload.last) lines.push(texts.last);
	// Mentions nobody: the name is a link, not a notification.
	await sendSoverixAutomationMessage(channelService, {
		channel: logChannel,
		content: lines.join('\n'),
		mentionUserIds: [],
	});
	return true;
}

export const soverixWordFilterLogTask: WorkerTaskHandler = async (payload) => {
	const {getWorkerDependencies} = await import('@app/api/worker/WorkerContext');
	await sendSoverixWordFilterLog(
		getWorkerDependencies().channelService,
		payload as unknown as SoverixWordFilterLogPayload,
	);
};
