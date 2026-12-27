// SPDX-License-Identifier: AGPL-3.0-or-later

import {type ChannelID, createGuildID, createUserID, type MessageID, type UserID} from '@app/api/BrandedTypes';
import type {MessageRequest, MessageUpdateRequest} from '@app/api/channel/MessageTypes';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import {Logger} from '@app/api/Logger';
import type {GuildMember} from '@app/api/models/GuildMember';
import type {Message} from '@app/api/models/Message';
import type {MessageSnapshot} from '@app/api/models/MessageSnapshot';
import type {User} from '@app/api/models/User';
import type {Webhook} from '@app/api/models/Webhook';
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
import {type ActiveSoverixWordFilter, soverixWordFilterCache} from '@app/api/soverix_automation/SoverixWordFilterCache';
import {SoverixWordFilterBlockedError} from '@app/api/soverix_automation/SoverixWordFilterErrors';
import type {SoverixWordFilterLogPayload} from '@app/api/soverix_automation/SoverixWordFilterLog';
import type {SoverixWordFilterFound} from '@app/api/soverix_automation/SoverixWordFilterMatcher';
import {maskSoverixWord} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {SoverixWordFilterOutcome} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';

/*
 * Called from upstream code (MessageSendService, MessageEditService) before anything is stored. Only a match looks at
 * permissions or leaves the process. The filter fails open: an error of its own never stops a message.
 * Bots are not checked, their messages are often about the words themselves. Webhooks, nicknames and the titles of
 * threads are checked when the community asks for it. The message protection (SoverixProtectionHooks) runs on the
 * messages of members too.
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

type LogEntry = Omit<SoverixWordFilterLogPayload, 'rule' | 'mode' | 'action' | 'full_rule' | 'found' | 'last'>;

function logMatch({settings, matcher}: ActiveSoverixWordFilter, match: SoverixWordFilterFound, entry: LogEntry): void {
	if (!settings.log_channel_id) return;
	const {text, mode} = match.entry;
	void enqueueLog({...entry, rule: maskSoverixWord(text), mode, action: match.action, last: false}, () =>
		settings.log_full_words ? {full_rule: text, found: matcher.excerpt(match)} : {},
	);
}

type WordCheck = Pick<SoverixCheckedMessage, 'user' | 'authChannel' | 'messageId' | 'edited' | 'nonce' | 'texts'> & {
	/** What `texts` gives is only the title of a thread, it is checked when the community wants that. */
	isTitle?: boolean;
	/** The title of a forum post, together with its first message: they earn one punishment. */
	title?: string;
};

/** Throws only SoverixWordFilterBlockedError. */
async function checkWords(params: WordCheck): Promise<void> {
	const {user, authChannel, messageId, edited, nonce, texts, isTitle, title} = params;
	const {channel, guild} = authChannel;
	if (!guild || user.isBot || user.id === SYSTEM_USER_ID) return;
	const place = isTitle ? 'thread' : null;
	let blocked = false;
	let outcome: SoverixWordFilterOutcome | null = null;
	try {
		const guildId = createGuildID(BigInt(guild.id));
		const filter = soverixWordFilterCache.get(guildId);
		if (!filter || isPlaceExempt(authChannel, filter.settings)) return;
		if (isTitle && !filter.settings.check_thread_names) return;
		const checked = [...texts(), filter.settings.check_thread_names ? title : null].filter((text): text is string =>
			Boolean(text),
		);
		const match = filter.matcher.find(checked);
		if (!match || (filter.settings.exempt_moderators && (await isModerator(authChannel)))) return;
		blocked = match.action !== 'log';
		if (blocked) {
			const sanctions = await import('@app/api/soverix_automation/SoverixWordFilterSanctions');
			const attempt = edited ? `edit:${messageId}` : nonce;
			const isNew = !attempt || (await sanctions.claimSoverixWordFilterMessage(guildId, user.id, attempt, checked));
			if (!isNew) throw new SoverixWordFilterBlockedError(null, place);
			outcome = await sanctions.applySoverixWordFilterSanction(
				guildId,
				user.id,
				match,
				filter.settings.escalation,
				'Soverix word filter',
				{rule: maskSoverixWord(match.entry.text), channelId: channel.id},
			);
		}
		logMatch(filter, match, {
			guild_id: guild.id,
			channel_id: channel.id.toString(),
			user_id: user.id.toString(),
			...(isTitle && {place: 'thread'}),
			// A blocked new message never exists.
			message_id: blocked && !edited ? null : (messageId?.toString() ?? null),
			edited,
			outcome,
		});
	} catch (error) {
		if (error instanceof SoverixWordFilterBlockedError) throw error;
		Logger.error({error, guildId: guild.id, blocked}, 'The word filter failed');
	}
	if (blocked) throw new SoverixWordFilterBlockedError(outcome, place);
}

/**
 * Links, words, spam. The first one that stops the message is the only one that counts: a message is never punished
 * twice. Editing is no spam.
 */
async function check(message: SoverixCheckedMessage, title?: string): Promise<void> {
	await checkSoverixLinks(message);
	await checkWords({...message, title});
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
	/** The title of that post. */
	title?: string;
}): Promise<void> {
	const {user, authChannel, data, snapshots, messageId, title} = params;
	const message: SoverixCheckedMessage = {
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
	};
	await check(message, title);
}

/** A new title of a thread or a post. A forum post that is just created comes with its message above. */
export async function assertSoverixWordFilterAllowsThreadName(params: {
	userId: UserID;
	/** null: not loaded yet. */
	user: Pick<User, 'isBot'> | null;
	authChannel: SoverixAuthorChannel;
	name: string;
}): Promise<void> {
	const {userId, authChannel, name} = params;
	const {guild} = authChannel;
	if (!guild || !soverixWordFilterCache.get(createGuildID(BigInt(guild.id)))?.settings.check_thread_names) return;
	let {user} = params;
	if (!user) {
		const {getUserRepository} = await import('@app/api/middleware/ServiceSingletons');
		user = await getUserRepository().findUnique(userId);
	}
	await checkWords({
		user: {id: userId, isBot: user?.isBot ?? false},
		authChannel,
		messageId: null,
		edited: false,
		texts: () => [name],
		isTitle: true,
	});
}

/** A nickname that a member gives themselves. It is refused or logged, nobody is punished for it. */
export async function assertSoverixWordFilterAllowsNickname(params: {
	user: Pick<User, 'id' | 'isBot'>;
	member: GuildMember;
	nickname: string | null;
	hasPermission: (permission: bigint) => Promise<boolean>;
}): Promise<void> {
	const {user, member, nickname, hasPermission} = params;
	if (!nickname || nickname === member.nickname || user.isBot) return;
	let blocked = false;
	try {
		const filter = soverixWordFilterCache.get(member.guildId);
		if (!filter?.settings.check_nicknames) return;
		const {exempt_role_ids: exempt, exempt_moderators: exemptModerators} = filter.settings;
		if ([...member.roleIds].some((id) => exempt.includes(id.toString()))) return;
		const match = filter.matcher.find([nickname]);
		if (!match || (exemptModerators && (await isModerator({hasPermission})))) return;
		blocked = match.action !== 'log';
		logMatch(filter, match, {
			guild_id: member.guildId.toString(),
			channel_id: null,
			user_id: user.id.toString(),
			place: 'nickname',
			message_id: null,
			edited: false,
			outcome: null,
		});
	} catch (error) {
		Logger.error({error, guildId: member.guildId.toString(), blocked}, 'The word filter failed on a nickname');
	}
	if (blocked) throw new SoverixWordFilterBlockedError(null, 'nickname');
}

/**
 * A message of a webhook, new or edited. It is refused or logged. Who refuses it matters: the ordinary webhook address
 * answers 403 with no Retry-After, so the sender knows that trying again is pointless. The addresses for other
 * services (Slack, GitHub, Instatus, Libredesk) use allowsSoverixServiceWebhook.
 */
export async function assertSoverixWordFilterAllowsWebhook(params: {
	webhook: Pick<Webhook, 'id' | 'name' | 'guildId' | 'channelId'>;
	threadId: ChannelID | null;
	data: MessageRequest | MessageUpdateRequest;
	/** The name shown instead of the one of the webhook, and the title of a new post. */
	names?: ReadonlyArray<string | null | undefined>;
	messageId?: MessageID;
}): Promise<void> {
	const {webhook, threadId, data, names = [], messageId} = params;
	const {guildId, channelId} = webhook;
	if (!guildId || !channelId) return;
	let blocked = false;
	try {
		const filter = soverixWordFilterCache.get(guildId);
		if (!filter?.settings.check_webhooks) return;
		const texts = [...names, ...requestTexts(data)].filter((text): text is string => Boolean(text));
		const match = filter.matcher.find(texts);
		if (!match) return;
		const {findSoverixGuildChannel} = await import('@app/api/soverix_automation/SoverixAutomationChannels');
		const category = (await findSoverixGuildChannel(guildId, channelId))?.parentId;
		const places = [threadId, channelId, category];
		if (places.some((id) => id != null && filter.settings.exempt_channel_ids.includes(id.toString()))) return;
		blocked = match.action !== 'log';
		logMatch(filter, match, {
			guild_id: guildId.toString(),
			channel_id: (threadId ?? channelId).toString(),
			user_id: webhook.id.toString(),
			place: 'webhook',
			webhook_name: webhook.name ?? undefined,
			message_id: messageId?.toString() ?? null,
			edited: messageId !== undefined,
			outcome: null,
		});
	} catch (error) {
		Logger.error({error, guildId: guildId.toString(), blocked}, 'The word filter failed on a webhook');
	}
	if (blocked) throw new SoverixWordFilterBlockedError(null, 'webhook');
}

/**
 * For the services that only know success and failure. GitHub, Slack senders and the others try again after a failure,
 * or turn the webhook off. They get their ordinary answer, and the message does not appear: only the log tells about it.
 */
export async function allowsSoverixServiceWebhook(
	params: Parameters<typeof assertSoverixWordFilterAllowsWebhook>[0],
): Promise<boolean> {
	return await assertSoverixWordFilterAllowsWebhook(params).then(
		() => true,
		(error) => {
			if (error instanceof SoverixWordFilterBlockedError) return false;
			throw error;
		},
	);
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
