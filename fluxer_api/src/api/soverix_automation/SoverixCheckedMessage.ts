// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, MessageID, UserID} from '@app/api/BrandedTypes';
import type {MessageRequest, MessageUpdateRequest} from '@app/api/channel/MessageTypes';
import type {AuthenticatedChannel} from '@app/api/channel/services/AuthenticatedChannel';
import type {Embed} from '@app/api/models/Embed';
import type {MessageSnapshot} from '@app/api/models/MessageSnapshot';
import type {User} from '@app/api/models/User';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import type {SoverixWordFilterSettings} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {ms} from 'itty-time';

/* What the word filter and the message protection share: the message they check, and who is exempt. */

/** Long enough for the message to exist when the worker links to it. */
export const SOVERIX_LOG_DELAY_MS = ms('3 seconds');
export const SOVERIX_LOG_LINES_PER_MINUTE = 5;
const LOG_WINDOW_SECONDS = 60;

export type SoverixAuthorChannel = Pick<
	AuthenticatedChannel,
	'channel' | 'guild' | 'member' | 'hasPermission' | 'thread'
>;

export interface SoverixCheckedMessage {
	user: Pick<User, 'id' | 'isBot'>;
	authChannel: SoverixAuthorChannel;
	messageId: MessageID | null;
	edited: boolean;
	/** The nonce of the client. */
	nonce?: string | null;
	/** What people wrote. */
	texts: () => Array<string | null | undefined>;
	/** The addresses in the fields of an embed. */
	urls: () => Array<string | null | undefined>;
	/** What the message was before an edit. */
	previous?: () => Array<string | null | undefined>;
	/** Can mention people. */
	content: string | null;
	/** What makes a message the same as another one: the text of it, of its poll and of what it forwards. */
	repeatable: string;
}

type Exemptions = Pick<SoverixWordFilterSettings, 'exempt_channel_ids' | 'exempt_role_ids'>;

export function requestTexts(data: MessageRequest | MessageUpdateRequest): Array<string | null | undefined> {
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

export const embedTexts = (embeds: ReadonlyArray<Embed>): Array<string | null | undefined> =>
	embeds.flatMap((embed) => [
		embed.title,
		embed.description,
		embed.footer?.text,
		embed.author?.name,
		...embed.fields.flatMap((field) => [field.name, field.value]),
	]);

export function snapshotTexts(snapshots: ReadonlyArray<MessageSnapshot>): Array<string | null | undefined> {
	return snapshots.flatMap((snapshot) => [
		snapshot.content,
		...embedTexts(richEmbeds(snapshot.embeds)),
		...snapshot.attachments.flatMap((attachment) => [attachment.title, attachment.description]),
	]);
}

type EmbedUrls = {
	url?: string | null;
	author?: {url?: string | null} | null;
	image?: {url?: string | null} | null;
	thumbnail?: {url?: string | null} | null;
};

export const embedUrls = (embeds: ReadonlyArray<EmbedUrls>): Array<string | null | undefined> =>
	embeds.flatMap(({url, author, image, thumbnail}) => [url, author?.url, image?.url, thumbnail?.url]);

/** The embeds of link previews repeat a link of the text, and add addresses that nobody typed. */
export const richEmbeds = (embeds: ReadonlyArray<Embed>): Array<Embed> =>
	embeds.filter((embed) => embed.type === 'rich');

export function isPlaceExempt({channel, member, thread}: SoverixAuthorChannel, settings: Exemptions): boolean {
	const places = [channel.id, channel.parentId, thread?.parent.id, thread?.parent.parentId];
	return (
		places.some((id) => id != null && settings.exempt_channel_ids.includes(id.toString())) ||
		(member?.roles.some((id) => settings.exempt_role_ids.includes(id)) ?? false)
	);
}

export async function isModerator({hasPermission}: Pick<SoverixAuthorChannel, 'hasPermission'>): Promise<boolean> {
	return (await hasPermission(Permissions.MANAGE_MESSAGES)) || (await hasPermission(Permissions.MANAGE_GUILD));
}

/** Which log line of the member this is within a minute. The log of a filter ends with a note after a few. */
export async function countSoverixLogLine(filter: 'wf' | 'mp', guildId: GuildID, userId: UserID): Promise<number> {
	const {getKVClient} = await import('@app/api/middleware/ServiceRegistry');
	const kv = getKVClient();
	const key = `svx:${filter}:log:${guildId}:${userId}`;
	const count = await kv.incr(key);
	if (count === 1) await kv.expire(key, LOG_WINDOW_SECONDS);
	return count;
}
