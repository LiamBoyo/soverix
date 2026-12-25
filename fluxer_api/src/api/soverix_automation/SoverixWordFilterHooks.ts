// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID, type MessageID, type UserID} from '@app/api/BrandedTypes';
import type {MessageRequest, MessageUpdateRequest} from '@app/api/channel/MessageTypes';
import type {AuthenticatedChannel} from '@app/api/channel/services/AuthenticatedChannel';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import {Logger} from '@app/api/Logger';
import type {Message} from '@app/api/models/Message';
import type {MessageSnapshot} from '@app/api/models/MessageSnapshot';
import type {User} from '@app/api/models/User';
import {soverixWordFilterCache} from '@app/api/soverix_automation/SoverixWordFilterCache';
import {SoverixWordFilterBlockedError} from '@app/api/soverix_automation/SoverixWordFilterErrors';
import type {SoverixWordFilterLogPayload} from '@app/api/soverix_automation/SoverixWordFilterLog';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {maskSoverixWord} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {
	SoverixWordFilterOutcome,
	SoverixWordFilterSettings,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {ms} from 'itty-time';

/*
 * Called from upstream code (MessageSendService, MessageEditService) before anything is stored. Only a match looks at
 * permissions or leaves the process. The filter fails open: an error of its own never stops a message.
 * Bots and webhooks are not checked, their messages are often about the words themselves.
 */

/** Long enough for the message to exist when the worker links to it. */
const LOG_DELAY_MS = ms('3 seconds');
const LOG_WINDOW_SECONDS = 60;
const LOG_PER_WINDOW = 5;

type AuthorChannel = Pick<AuthenticatedChannel, 'channel' | 'guild' | 'member' | 'hasPermission' | 'thread'>;

interface FilterInput {
	user: Pick<User, 'id' | 'isBot'>;
	authChannel: AuthorChannel;
	messageId: MessageID | null;
	edited: boolean;
	/** The nonce of the client. */
	nonce?: string | null;
	texts: () => Array<string | null | undefined>;
}

function requestTexts(data: MessageRequest | MessageUpdateRequest): Array<string | null | undefined> {
	const poll = 'poll' in data ? data.poll : null;
	return [
		data.content,
		poll?.question.text,
		...(poll?.answers.map((answer) => answer.poll_media.text) ?? []),
		...(data.embeds ?? []).flatMap((embed) => [
			embed.title,
			embed.description,
			embed.footer?.text,
			embed.author?.name,
			embed.image?.description,
			embed.thumbnail?.description,
			...(embed.fields ?? []).flatMap((field) => [field.name, field.value]),
		]),
		...(data.attachments ?? []).flatMap((attachment) => [attachment.title, attachment.description]),
	];
}

function snapshotTexts(snapshots: ReadonlyArray<MessageSnapshot>): Array<string | null | undefined> {
	return snapshots.flatMap((snapshot) => [
		snapshot.content,
		...snapshot.embeds
			.filter((embed) => embed.type === 'rich')
			.flatMap((embed) => [
				embed.title,
				embed.description,
				embed.footer?.text,
				embed.author?.name,
				...embed.fields.flatMap((field) => [field.name, field.value]),
			]),
		...snapshot.attachments.flatMap((attachment) => [attachment.title, attachment.description]),
	]);
}

function isPlaceExempt({channel, member, thread}: AuthorChannel, settings: SoverixWordFilterSettings): boolean {
	const places = [channel.id, channel.parentId, thread?.parent.id, thread?.parent.parentId];
	return (
		places.some((id) => id != null && settings.exempt_channel_ids.includes(id.toString())) ||
		(member?.roles.some((id) => settings.exempt_role_ids.includes(id)) ?? false)
	);
}

async function isModerator({hasPermission}: AuthorChannel): Promise<boolean> {
	return (await hasPermission(Permissions.MANAGE_MESSAGES)) || (await hasPermission(Permissions.MANAGE_GUILD));
}

async function enqueueLog(
	payload: SoverixWordFilterLogPayload,
	fullWords: () => Pick<SoverixWordFilterLogPayload, 'full_rule' | 'found'>,
): Promise<void> {
	try {
		const {getKVClient, getWorkerService} = await import('@app/api/middleware/ServiceRegistry');
		const kv = getKVClient();
		const key = `svx:wf:log:${payload.guild_id}:${payload.user_id}`;
		const count = await kv.incr(key);
		if (count === 1) await kv.expire(key, LOG_WINDOW_SECONDS);
		// A timeout is always worth a line.
		if (count > LOG_PER_WINDOW && payload.outcome?.timeout !== 'applied') return;
		await getWorkerService().addJob(
			'soverixWordFilterLog',
			{...payload, ...fullWords(), last: count === LOG_PER_WINDOW},
			{runAt: new Date(Date.now() + LOG_DELAY_MS)},
		);
	} catch (error) {
		Logger.warn({error, guildId: payload.guild_id}, 'Could not queue a word filter log message');
	}
}

/** Throws only SoverixWordFilterBlockedError. */
async function check({user, authChannel, messageId, edited, nonce, texts}: FilterInput): Promise<void> {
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

export async function assertSoverixWordFilterAllowsMessage(params: {
	user: User;
	authChannel: AuthorChannel;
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
	});
}

/** Only new text counts: an older message can still lose its embeds or attachments. */
export async function assertSoverixWordFilterAllowsEdit(params: {
	userId: UserID;
	user: User | null;
	authChannel: AuthorChannel;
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
	});
}
