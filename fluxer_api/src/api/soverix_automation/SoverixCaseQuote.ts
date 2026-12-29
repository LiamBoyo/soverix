// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	type ChannelID,
	createChannelID,
	createMessageID,
	createUserID,
	type GuildID,
	guildIdToRoleId,
	type MessageID,
	type UserID,
} from '@app/api/BrandedTypes';
import type {ChannelService} from '@app/api/channel/services/ChannelService';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import type {Channel} from '@app/api/models/Channel';
import type {Message} from '@app/api/models/Message';
import {
	findSoverixGuildChannel,
	getSoverixRolePermissions,
} from '@app/api/soverix_automation/SoverixAutomationChannels';
import {ChannelOverwriteTypes, ChannelTypes, Permissions} from '@fluxer/constants/src/ChannelConstants';
import {
	SOVERIX_CASE_QUOTE_MAX_FILES as MAX_FILES,
	SOVERIX_CASE_QUOTE_MAX_LENGTH as MAX_LENGTH,
} from '@fluxer/constants/src/SoverixCaseConstants';
import {FluxerError} from '@fluxer/errors/src/FluxerError';
import type {SoverixCaseMessageRef, SoverixCaseQuote} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
import {seconds} from 'itty-time';

/*
 * A warning can be about a message. The case keeps the link and a short part of the text, so the reason is still known
 * when the message is gone. Only those who can read the channel of the message may read the quote.
 */

/** A moderator who writes the reason for longer than this gets the message as it is then. */
const PREVIEW_TTL_SECONDS = seconds('15 minutes');
const READ = Permissions.VIEW_CHANNEL | Permissions.READ_MESSAGE_HISTORY;

/** Who asks for the message, and whose it has to be. */
interface QuoteReader {
	channels: ChannelService;
	guildId: GuildID;
	userId: UserID;
}

export interface SoverixCaseSource {
	channelId: ChannelID;
	messageId: MessageID;
	quote: SoverixCaseQuote | null;
}

/** Plain text in one line. It names nobody: those who are mentioned have no part in the case. */
export function toSoverixQuoteText(content: string): string {
	const text = content
		.replace(/\s+/gu, ' ')
		// Before the mentions: an invisible character could hide one.
		.replace(/\p{C}/gu, '')
		.replace(/<a?(:\w+:)\d+>/gu, '$1')
		// eslint-disable-next-line fluxer/no-message-syntax-scan -- makes plain text, nothing is rendered
		.replace(/<@[!&]?\d+>/gu, '@\u2026')
		// eslint-disable-next-line fluxer/no-message-syntax-scan -- makes plain text, nothing is rendered
		.replace(/<#\d+>/gu, '#\u2026')
		.replace(/<(\/[^:>]*):\d+>/gu, '$1')
		.trim();
	const characters = Array.from(text);
	return characters.length <= MAX_LENGTH ? text : `${characters.slice(0, MAX_LENGTH - 1).join('')}\u2026`;
}

/** Null when there is neither text nor a file in it: a poll, or a forwarded message. */
function quoteOf({content, attachments, stickers}: Message): SoverixCaseQuote | null {
	const text = toSoverixQuoteText(content ?? '');
	const files = [
		...attachments.map(({contentType}) => (contentType?.startsWith('image/') ? ('image' as const) : ('file' as const))),
		...stickers.map(() => 'image' as const),
	].slice(0, MAX_FILES);
	return text || files.length > 0 ? {text, files} : null;
}

const FILE_TEXTS = {en: {image: '[image]', file: '[file]'}, hu: {image: '[kép]', file: '[fájl]'}} as const;

/** One line. Escape it before it goes into a message. */
export const describeSoverixQuote = ({text, files}: SoverixCaseQuote, language: 'en' | 'hu'): string =>
	[...(text ? [text] : []), ...files.map((file) => FILE_TEXTS[language][file])].join(' ');

const viewerFor = (userId: UserID) => ({kind: 'user' as const, userId, bot: false, capable: true});

/** Whether somebody can read what was written in a channel. No for one that is gone. */
export async function canReadSoverixSource(
	channels: ChannelService,
	userId: UserID,
	channelId: ChannelID,
): Promise<boolean> {
	try {
		const {hasPermission} = await channels.channelData.auth.getChannelAuthenticated({
			userId,
			channelId,
			viewer: viewerFor(userId),
		});
		return await hasPermission(READ);
	} catch (error) {
		if (error instanceof FluxerError) return false;
		throw error;
	}
}

async function readMessage(
	{channels, guildId, userId}: QuoteReader,
	targetId: UserID,
	{channel_id, message_id}: SoverixCaseMessageRef,
): Promise<SoverixCaseSource | null> {
	const channelId = createChannelID(channel_id);
	const messageId = createMessageID(message_id);
	if (!(await findSoverixGuildChannel(guildId, channelId))) return null;
	if (!(await canReadSoverixSource(channels, userId, channelId))) return null;
	let message: Message;
	try {
		message = await channels.messages.retrieval.getMessage({
			userId,
			viewer: viewerFor(userId),
			channelId,
			messageId,
		});
	} catch (error) {
		if (error instanceof FluxerError) return null;
		throw error;
	}
	if (message.authorId !== targetId || message.webhookId !== null) return null;
	return {channelId, messageId, quote: quoteOf(message)};
}

const previewKey = ({guildId, userId}: QuoteReader, targetId: UserID, ref: SoverixCaseMessageRef) =>
	`svx:case:quote:${guildId}:${userId}:${targetId}:${ref.channel_id}:${ref.message_id}`;

/** What the dialog shows. It is kept for a while: the case gets exactly this, even if the member deletes the message. */
export async function previewSoverixCaseSource(
	reader: QuoteReader,
	targetId: UserID,
	ref: SoverixCaseMessageRef,
): Promise<SoverixCaseSource | null> {
	const source = await readMessage(reader, targetId, ref);
	const key = previewKey(reader, targetId, ref);
	if (source) await getKVClient().setex(key, PREVIEW_TTL_SECONDS, JSON.stringify({quote: source.quote}));
	return source;
}

/** For the warning itself. Null when the message cannot be used. */
export async function takeSoverixCaseSource(
	reader: QuoteReader,
	targetId: UserID,
	ref: SoverixCaseMessageRef,
): Promise<SoverixCaseSource | null> {
	const kv = getKVClient();
	const key = previewKey(reader, targetId, ref);
	const seen = await kv.get(key);
	if (seen === null) return await readMessage(reader, targetId, ref);
	await kv.del(key);
	const {quote} = JSON.parse(seen) as Pick<SoverixCaseSource, 'quote'>;
	return {channelId: createChannelID(ref.channel_id), messageId: createMessageID(ref.message_id), quote};
}

/** The channel whose permissions decide. Null when no role can tell who reads it. */
async function findReadableByRole(guildId: GuildID, channelId: ChannelID): Promise<Channel | null> {
	const channel = await findSoverixGuildChannel(guildId, channelId);
	if (!channel?.isThread()) return channel;
	if (channel.type === ChannelTypes.PRIVATE_THREAD || !channel.parentId) return null;
	return await findSoverixGuildChannel(guildId, channel.parentId);
}

/**
 * Whether everyone who reads the log can read the channel of the message too. Every role is looked at alone, and more
 * roles can only add to that, except where a role or a member is denied: then the answer is no, to be safe.
 */
export async function canSoverixLogQuote(
	channels: ChannelService,
	guildId: GuildID,
	logChannel: Channel,
	sourceId: ChannelID,
): Promise<boolean> {
	const source = await findReadableByRole(guildId, sourceId);
	if (!source) return false;
	const everyoneId = guildIdToRoleId(guildId);
	for (const [id, {deny}] of source.permissionOverwrites) {
		if (id !== everyoneId && (deny & READ) !== 0n) return false;
	}
	const roles = await getGuildRepository().listRoles(guildId);
	const everyone = roles.find(({id}) => id === everyoneId)?.permissions ?? 0n;
	for (const role of roles) {
		const base = everyone | role.permissions;
		if ((base & Permissions.ADMINISTRATOR) !== 0n) continue;
		const readsLog = (getSoverixRolePermissions(logChannel, guildId, role, base) & Permissions.VIEW_CHANNEL) !== 0n;
		if (readsLog && (getSoverixRolePermissions(source, guildId, role, base) & READ) !== READ) return false;
	}
	for (const [id, {type, allow}] of logChannel.permissionOverwrites) {
		if (type !== ChannelOverwriteTypes.MEMBER || (allow & Permissions.VIEW_CHANNEL) === 0n) continue;
		if (!(await canReadSoverixSource(channels, createUserID(BigInt(id.toString())), source.id))) return false;
	}
	return true;
}
