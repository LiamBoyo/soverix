// SPDX-License-Identifier: AGPL-3.0-or-later

import {randomUUID} from 'node:crypto';
import {createGuildID, createMessageID, createUserID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import type {ChannelService} from '@app/api/channel/services/ChannelService';
import {type GuildUpdateLocks, withGuildUpdateLock} from '@app/api/guild/GuildUpdateLock';
import {Logger} from '@app/api/Logger';
import {getKVClient, getSnowflakeService, getWorkerService} from '@app/api/middleware/ServiceRegistry';
import {getChannelRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import type {Channel} from '@app/api/models/Channel';
import {sendSoverixAutomationMessage} from '@app/api/soverix_automation/SoverixAutomationSender';
import {isSoverixCaseLogOn} from '@app/api/soverix_automation/SoverixCaseHooks';
import {canSoverixLogQuote, describeSoverixQuote} from '@app/api/soverix_automation/SoverixCaseQuote';
import {
	soverixCaseRepository as caseLog,
	soverixCaseQuote,
	soverixCaseSettings,
} from '@app/api/soverix_automation/SoverixCaseRepository';
import {
	describeSoverixMessageLink,
	describeSoverixTimeout,
	isSoverixTextBanned,
	nameSoverixMember,
	openSoverixLog,
	SOVERIX_LOG_TEXTS,
} from '@app/api/soverix_automation/SoverixWordFilterLog';
import {escapeSoverixAutomationName} from '@fluxer/constants/src/SoverixAutomationConstants';
import type {SoverixCaseNotice} from '@fluxer/constants/src/SoverixCaseConstants';
import type {SoverixWordFilterOutcome} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';
import {seconds} from 'itty-time';

/*
 * After a warning by hand the worker tells the member, keeps in the case whether that worked, and writes the log of the
 * community. A job can run again after an error: the member still gets one message, and the log one entry.
 */

export interface SoverixCaseNoticePayload {
	/** The same in every attempt. */
	id: string;
	event: 'warned' | 'voided';
	guild_id: string;
	user_id: string;
	/** Who warned, or who voided the warning. */
	actor_id: string;
	/** null: the case could not be stored. */
	case_number: number | null;
	reason: string;
	counts: boolean;
	outcome: SoverixWordFilterOutcome | null;
	/** What the member gets. null: nothing. */
	message: string | null;
	/** The state before the job. null: a voided warning, nobody is told about that. */
	notice: SoverixCaseNotice | null;
}

export interface SoverixCaseNoticeDeps {
	channelService: ChannelService;
	locks: GuildUpdateLocks;
	/** False when it could not be sent. */
	sendDm: (userId: UserID, content: string) => Promise<boolean>;
}

const STATE_TTL_SECONDS = seconds('7 days');

const TEXTS = {
	en: {
		warned: 'Warning',
		voided: 'Warning voided',
		member: 'Member',
		moderator: 'Moderator',
		voidedBy: 'Voided by',
		reason: 'Reason',
		quote: 'Quote',
		counts: 'Counts towards the automatic timeout',
		yes: 'yes',
		no: 'no',
		notice: 'Notification',
		sent: '✅ the member received it',
		failed: '❌ it could not be sent',
		unknown: '❔ sending was interrupted, it may not have arrived',
		off: 'turned off',
	},
	hu: {
		warned: 'Figyelmeztetés',
		voided: 'Figyelmeztetés érvénytelenítve',
		member: 'Tag',
		moderator: 'Moderátor',
		voidedBy: 'Érvénytelenítette',
		reason: 'Indok',
		quote: 'Idézet',
		counts: 'Beleszámít az automatikus korlátozásba',
		yes: 'igen',
		no: 'nem',
		notice: 'Értesítés',
		sent: '✅ a tag megkapta',
		failed: '❌ nem sikerült elküldeni',
		unknown: '❔ a küldés megszakadt, lehet, hogy nem érkezett meg',
		off: 'kikapcsolva',
	},
} as const;

/** Queues nothing when there is nobody to tell and no log channel. */
export async function queueSoverixCaseNotice(payload: Omit<SoverixCaseNoticePayload, 'id'>): Promise<void> {
	if (payload.message === null) {
		const row = await caseLog.getGuild(createGuildID(BigInt(payload.guild_id)));
		if (!soverixCaseSettings(row).log_channel_id) return;
	}
	await getWorkerService().addJob('soverixCaseNotice', {...payload, id: randomUUID()});
}

/** Sends the message at most once, whatever happens to the job. */
async function tellMember(
	{sendDm}: SoverixCaseNoticeDeps,
	{id, user_id, message, notice}: SoverixCaseNoticePayload,
): Promise<SoverixCaseNotice | null> {
	if (message === null) return notice;
	const kv = getKVClient();
	const key = `svx:case:notice:${id}`;
	const interrupted: SoverixCaseNotice = 'unknown';
	if (!(await kv.setnx(key, interrupted, STATE_TTL_SECONDS))) {
		return ((await kv.get(key)) as SoverixCaseNotice | null) ?? interrupted;
	}
	let sent = false;
	try {
		sent = await sendDm(createUserID(BigInt(user_id)), message);
	} catch (error) {
		Logger.warn({error, userId: user_id}, 'Could not tell a member about a warning');
	}
	const result: SoverixCaseNotice = sent ? 'sent' : 'failed';
	await kv.setex(key, STATE_TTL_SECONDS, result);
	return result;
}

/** Under the lock of the guild: a moderator may be editing the case right now. */
async function storeNotice(
	{locks}: SoverixCaseNoticeDeps,
	{guild_id, case_number: caseNumber}: SoverixCaseNoticePayload,
	notice: SoverixCaseNotice | null,
): Promise<void> {
	if (notice === null || caseNumber === null) return;
	const guildId = createGuildID(BigInt(guild_id));
	await withGuildUpdateLock(locks, guildId, async () => {
		const row = await caseLog.get(guildId, caseNumber);
		if (row && row.notice !== notice) await caseLog.save({...row, notice});
	});
}

/**
 * The link to the message, and the quote where every reader of the log can read the original channel too. Both come
 * from the case and not from the job: a case that was voided meanwhile has no quote any more.
 */
async function describeSource(
	{channelService}: SoverixCaseNoticeDeps,
	{
		guildId,
		caseNumber,
		logChannel,
		language,
	}: {
		guildId: GuildID;
		caseNumber: number | null;
		logChannel: Channel;
		language: 'en' | 'hu';
	},
): Promise<Array<string>> {
	const row = caseNumber === null ? null : await caseLog.get(guildId, caseNumber);
	if (!row?.channel_id || !row.message_id) return [];
	const link = await describeSoverixMessageLink(SOVERIX_LOG_TEXTS[language], {
		guild_id: guildId.toString(),
		channel_id: row.channel_id.toString(),
		message_id: row.message_id.toString(),
	});
	const quote = soverixCaseQuote(row);
	if (!quote || isSoverixTextBanned(quote.text, guildId, logChannel.id)) return link;
	if (!(await canSoverixLogQuote(channelService, guildId, logChannel, row.channel_id))) return link;
	return [...link, `${TEXTS[language].quote}: ${escapeSoverixAutomationName(describeSoverixQuote(quote, language))}`];
}

async function writeLog(
	deps: SoverixCaseNoticeDeps,
	payload: SoverixCaseNoticePayload,
	notice: SoverixCaseNotice | null,
): Promise<boolean> {
	const {channelService} = deps;
	const guildId = createGuildID(BigInt(payload.guild_id));
	const row = await caseLog.getGuild(guildId);
	const {log_channel_id: logChannelId} = soverixCaseSettings(row);
	if (!row || !logChannelId || !(await isSoverixCaseLogOn(guildId))) return false;
	const log = await openSoverixLog(guildId, payload, logChannelId, row.updated_by);
	if (!log) return false;
	const {logChannel, member, language, isPublic} = log;
	const kv = getKVClient();
	const key = `svx:case:log:${payload.id}`;
	const fresh = (await getSnowflakeService().generateForChannel(logChannel.id)).toString();
	const isFirst = await kv.setnx(key, fresh, STATE_TTL_SECONDS);
	const messageId = createMessageID(BigInt(isFirst ? fresh : ((await kv.get(key)) ?? fresh)));
	if (!isFirst && (await getChannelRepository().messages.getMessage(logChannel.id, messageId))) return true;
	const texts = TEXTS[language];
	const common = SOVERIX_LOG_TEXTS[language];
	const {event, counts, outcome, reason, actor_id: actorId, case_number: caseNumber} = payload;
	const isWarning = event === 'warned';
	const actor = isPublic ? null : await getUserRepository().findUnique(createUserID(BigInt(actorId)));
	const source = isWarning && !isPublic ? await describeSource(deps, {guildId, caseNumber, logChannel, language}) : [];
	const {warnings, warning_limit: limit} = outcome ?? {};
	const total = warnings ? ` (${limit ? `${warnings}/${limit}` : warnings})` : '';
	const timeout = describeSoverixTimeout(common, outcome);
	const lines = [
		`**${texts[event]}**${caseNumber === null ? '' : ` · #${caseNumber}`}`,
		`${texts.member}: ${member}`,
		// Not for everyone's eyes.
		...(isPublic
			? []
			: [
					`${isWarning ? texts.moderator : texts.voidedBy}: ${nameSoverixMember(actorId, actor)}`,
					`${texts.reason}: ${escapeSoverixAutomationName(reason)}`,
				]),
		...source,
		...(isWarning ? [`${texts.counts}: ${counts ? `${texts.yes}${total}` : texts.no}`] : []),
		...(timeout ? [`${common.action}: ${timeout}`] : []),
		...(notice && notice !== 'pending' ? [`${texts.notice}: ${texts[notice]}`] : []),
	];
	await sendSoverixAutomationMessage(channelService, {
		channel: logChannel,
		messageId,
		content: lines.join('\n'),
		mentionUserIds: [],
	});
	return true;
}

/** Returns whether there is a log entry. Throws when something has to be tried again. */
export async function runSoverixCaseNotice(
	deps: SoverixCaseNoticeDeps,
	payload: SoverixCaseNoticePayload,
): Promise<boolean> {
	const notice = await tellMember(deps, payload);
	// Neither of them stops the other one.
	const [stored, logged] = await Promise.allSettled([
		storeNotice(deps, payload, notice),
		writeLog(deps, payload, notice),
	]);
	if (stored.status === 'rejected') throw stored.reason;
	if (logged.status === 'rejected') throw logged.reason;
	return logged.value;
}

export const soverixCaseNoticeTask: WorkerTaskHandler = async (payload) => {
	const {getWorkerDependencies} = await import('@app/api/worker/WorkerContext');
	const {sendSoverixDm} = await import('@app/api/soverix_automation/SoverixAutomationDm');
	const {UserChannelService} = await import('@app/api/user/services/UserChannelService');
	const deps = getWorkerDependencies();
	const {channelService, userCacheService, userRepository} = deps;
	const userChannelService = new UserChannelService(
		userRepository,
		channelService,
		deps.channelRepository,
		deps.gatewayService,
		deps.snowflakeService,
		deps.userPermissionUtils,
		deps.limitConfigService,
	);
	await runSoverixCaseNotice(
		{
			channelService,
			locks: deps.cacheService,
			sendDm: (userId, content) =>
				sendSoverixDm(
					{
						channelService,
						userChannelService,
						userCacheService,
						userRepository,
						readStateService: deps.readStateService,
					},
					userId,
					content,
				),
		},
		payload as unknown as SoverixCaseNoticePayload,
	);
};
