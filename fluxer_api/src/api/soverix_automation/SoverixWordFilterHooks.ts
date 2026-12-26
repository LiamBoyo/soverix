// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID, createUserID, type MessageID, type UserID} from '@app/api/BrandedTypes';
import type {MessageRequest, MessageUpdateRequest} from '@app/api/channel/MessageTypes';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import {Logger} from '@app/api/Logger';
import type {Message} from '@app/api/models/Message';
import type {MessageSnapshot} from '@app/api/models/MessageSnapshot';
import type {User} from '@app/api/models/User';
import {
	countSoverixLogLine,
	embedTexts,
	embedUrls,
	isModerator,
	isPlaceExempt,
	requestTexts,
	richEmbeds,
	SOVERIX_LOG_DELAY_MS,
	SOVERIX_LOG_LINES_PER_MINUTE,
	type SoverixAuthorChannel,
	type SoverixCheckedMessage,
	snapshotTexts,
} from '@app/api/soverix_automation/SoverixCheckedMessage';
import {checkSoverixLinks, checkSoverixSpam} from '@app/api/soverix_automation/SoverixProtectionHooks';
import {soverixWordFilterCache} from '@app/api/soverix_automation/SoverixWordFilterCache';
import {SoverixWordFilterBlockedError} from '@app/api/soverix_automation/SoverixWordFilterErrors';
import type {SoverixWordFilterLogPayload} from '@app/api/soverix_automation/SoverixWordFilterLog';
import {maskSoverixWord} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {SoverixWordFilterOutcome} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';

/*
 * Called from upstream code (MessageSendService, MessageEditService) before anything is stored. Only a match looks at
 * permissions or leaves the process. The filter fails open: an error of its own never stops a message.
 * Bots and webhooks are not checked, their messages are often about the words themselves. The message protection
 * (SoverixProtectionHooks) runs at the same places.
 */

async function enqueueLog(
	payload: SoverixWordFilterLogPayload,
	fullWords: () => Pick<SoverixWordFilterLogPayload, 'full_rule' | 'found'>,
): Promise<void> {
	try {
		const {getWorkerService} = await import('@app/api/middleware/ServiceRegistry');
		const guildId = createGuildID(BigInt(payload.guild_id));
		const count = await countSoverixLogLine('wf', guildId, createUserID(BigInt(payload.user_id)));
		// A timeout is always worth a line.
		if (count > SOVERIX_LOG_LINES_PER_MINUTE && payload.outcome?.timeout !== 'applied') return;
		await getWorkerService().addJob(
			'soverixWordFilterLog',
			{...payload, ...fullWords(), last: count === SOVERIX_LOG_LINES_PER_MINUTE},
			{runAt: new Date(Date.now() + SOVERIX_LOG_DELAY_MS)},
		);
	} catch (error) {
		Logger.warn({error, guildId: payload.guild_id}, 'Could not queue a word filter log message');
	}
}

/** Throws only SoverixWordFilterBlockedError. */
async function checkWords({user, authChannel, messageId, edited, nonce, texts}: SoverixCheckedMessage): Promise<void> {
	const {channel, guild} = authChannel;
	if (!guild || user.isBot || user.id === SYSTEM_USER_ID) return;
	let blocked = false;
	let outcome: SoverixWordFilterOutcome | null = null;
	try {
		const guildId = createGuildID(BigInt(guild.id));
		const filter = soverixWordFilterCache.get(guildId);
		if (!filter || isPlaceExempt(authChannel, filter.settings)) return;
		const checked = texts().filter((text): text is string => Boolean(text));
		const match = filter.matcher.find(checked);
		if (!match || (filter.settings.exempt_moderators && (await isModerator(authChannel)))) return;
		blocked = match.action !== 'log';
		if (blocked) {
			const sanctions = await import('@app/api/soverix_automation/SoverixWordFilterSanctions');
			const attempt = edited ? `edit:${messageId}` : nonce;
			const isNew = !attempt || (await sanctions.claimSoverixWordFilterMessage(guildId, user.id, attempt, checked));
			if (!isNew) throw new SoverixWordFilterBlockedError();
			outcome = await sanctions.applySoverixWordFilterSanction(guildId, user.id, match, filter.settings.escalation);
		}
		if (filter.settings.log_channel_id) {
			const fullWords = () =>
				filter.settings.log_full_words ? {full_rule: match.entry.text, found: filter.matcher.excerpt(match)} : {};
			void enqueueLog(
				{
					guild_id: guild.id,
					channel_id: channel.id.toString(),
					user_id: user.id.toString(),
					// A blocked new message never exists.
					message_id: blocked && !edited ? null : (messageId?.toString() ?? null),
					rule: maskSoverixWord(match.entry.text),
					mode: match.entry.mode,
					action: match.action,
					edited,
					outcome,
					last: false,
				},
				fullWords,
			);
		}
	} catch (error) {
		if (error instanceof SoverixWordFilterBlockedError) throw error;
		Logger.error({error, guildId: guild.id, blocked}, 'The word filter failed');
	}
	if (blocked) throw new SoverixWordFilterBlockedError(outcome);
}

/**
 * Links, words, spam. The first one that stops the message is the only one that counts: a message is never punished
 * twice. Editing is no spam.
 */
async function check(message: SoverixCheckedMessage): Promise<void> {
	await checkSoverixLinks(message);
	await checkWords(message);
	if (!message.edited) await checkSoverixSpam(message);
}

export async function assertSoverixWordFilterAllowsMessage(params: {
	user: User;
	authChannel: SoverixAuthorChannel;
	data: MessageRequest;
	/** The content of a forwarded message. */
	snapshots?: ReadonlyArray<MessageSnapshot>;
	/** null: a forum post, checked before its thread exists. */
	messageId: MessageID | null;
}): Promise<void> {
	const {user, authChannel, data, snapshots, messageId} = params;
	await check({
		user,
		authChannel,
		messageId,
		edited: false,
		nonce: data.nonce,
		texts: () => [...requestTexts(data), ...snapshotTexts(snapshots ?? [])],
		urls: () => [
			...embedUrls(data.embeds ?? []),
			...(snapshots ?? []).flatMap((snapshot) => embedUrls(richEmbeds(snapshot.embeds))),
		],
		content: data.content ?? null,
		repeatable: [data.content, data.poll?.question.text, ...(snapshots ?? []).map(({content}) => content)]
			.filter(Boolean)
			.join('\n'),
	});
}

/** Only new text counts: an older message can still lose its embeds or attachments. */
export async function assertSoverixWordFilterAllowsEdit(params: {
	userId: UserID;
	user: User | null;
	authChannel: SoverixAuthorChannel;
	message: Message;
	data: MessageUpdateRequest;
}): Promise<void> {
	const {userId, user, authChannel, message, data} = params;
	await check({
		user: {id: userId, isBot: user?.isBot ?? false},
		authChannel,
		messageId: message.id,
		edited: true,
		texts: () => {
			const known = new Set<string | null | undefined>([
				message.content,
				...message.attachments.flatMap((attachment) => [attachment.title, attachment.description]),
			]);
			return requestTexts(data).filter((text) => !known.has(text));
		},
		urls: () => embedUrls(data.embeds ?? []),
		previous: () => {
			const embeds = richEmbeds(message.embeds);
			return [
				message.content,
				...message.attachments.flatMap((attachment) => [attachment.title, attachment.description]),
				...embedTexts(embeds),
				...embedUrls(embeds),
			];
		},
		content: null,
		repeatable: '',
	});
}
