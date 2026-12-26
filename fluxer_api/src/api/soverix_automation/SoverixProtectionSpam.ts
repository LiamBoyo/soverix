// SPDX-License-Identifier: AGPL-3.0-or-later

import {createHash, randomUUID} from 'node:crypto';
import type {ChannelID, GuildID, UserID} from '@app/api/BrandedTypes';
import {createMessageResponseDataService} from '@app/api/channel/services/message/MessageResponseDataService';
import {Logger} from '@app/api/Logger';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {
	type SOVERIX_PROTECTION_SPAM_RULES,
	SOVERIX_PROTECTION_WAVE_SECONDS as WAVE_SECONDS,
} from '@fluxer/constants/src/SoverixProtectionConstants';
import type {SoverixProtectionSettings} from '@fluxer/schema/src/domains/guild/SoverixProtectionSchemas';
import type {SoverixWordFilterOutcome} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {seconds} from 'itty-time';

/*
 * The counters of the spam rules. They live only in Valkey, every key ends on its own, and a text is there only as a
 * hash. Stopped messages count too: whoever goes on stays stopped.
 * svx:mp:flood:<guild>:<user>: the last messages of a member, in every channel together.
 * svx:mp:repeat:<guild>:<user>:<hash>: the times of one text.
 * svx:mp:punished:<guild>:<user>:<warn|timeout>: a wave of this member had its warning or timeout already.
 * svx:mp:wave:<guild>:<user>:<rule>: the id of the wave that is running, for the log. svx:mp:wave-*:<id>: about it.
 */

export type SoverixSpamRule = (typeof SOVERIX_PROTECTION_SPAM_RULES)[number];

// eslint-disable-next-line fluxer/no-message-syntax-scan -- one symbol for a reader, its id must not add to the length
const CUSTOM_EMOJI = /<a?:\w+:\d+>/gu;
// eslint-disable-next-line fluxer/no-message-syntax-scan -- only a quick look, the parser of the messages decides
const MENTION = /<@[!&]?\d+>/gu;
/** What joins the parts of an emoji is invisible, and goes with INVISIBLE. */
const EMOJI = /[#*\d]\ufe0f?\u20e3|[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}]|\ufe0e|\ufe0f/gu;
const INVISIBLE = /\p{Cf}/gu;
const SYMBOL = '\u25a1';
/** The log may be written late when the worker is busy. */
const WAVE_TTL_SECONDS = seconds('1 hour');

/**
 * What is compared, or null when the text can be no repetition: an empty one (only files or stickers), one of emojis
 * alone, and one that is too short. The flood rule still counts those.
 */
export function soverixRepeatText(text: string, minLength: number): string | null {
	if (text.replace(CUSTOM_EMOJI, '').replace(EMOJI, '').replace(INVISIBLE, '').trim() === '') return null;
	const compared = text.normalize('NFKC').toLowerCase().replace(INVISIBLE, '').replace(/\s+/gu, ' ').trim();
	const seen = compared.replace(CUSTOM_EMOJI, SYMBOL).replace(MENTION, SYMBOL);
	return Array.from(seen).length < minLength ? null : compared;
}

/** Adds one, and returns how many there are in the window. The same attempt never counts twice. */
async function countRecent(key: string, windowSeconds: number, attempt: string): Promise<number> {
	const kv = getKVClient();
	const now = Date.now();
	const start = now - windowSeconds * 1000;
	await kv.zadd(key, now, attempt);
	const [recent, ended] = await Promise.all([
		kv.zrangebyscore(key, start + 1, '+inf'),
		kv.zrangebyscore(key, '-inf', start),
		kv.expire(key, windowSeconds),
	]);
	if (ended.length > 0) await kv.zrem(key, ...ended);
	return recent.length;
}

/** Different members and roles in the text. */
async function countMentions(content: string, max: number): Promise<number> {
	const quick = new Set(content.match(MENTION)).size;
	if (quick <= max) return quick;
	// Not the ones in code, for example.
	const [mentions] = await createMessageResponseDataService().extractMentions([content]);
	return new Set([...(mentions?.users ?? []), ...(mentions?.roles.map((id) => `&${id}`) ?? [])]).size;
}

interface SpamMessage {
	attempt: string | null;
	content: string | null;
	repeatable: string;
}

/**
 * The rules that this message breaks. A repetition comes before the flood it is a part of, so one wave of the same
 * text stays one wave. A rule that fails lets the message through.
 */
export async function findSoverixSpam(
	guildId: GuildID,
	userId: UserID,
	{flood, repeat, mentions}: Pick<SoverixProtectionSettings, SoverixSpamRule>,
	{attempt, content, repeatable}: SpamMessage,
): Promise<Array<SoverixSpamRule>> {
	const member = attempt ?? randomUUID();
	const owner = `${guildId}:${userId}`;
	const rules: Record<SoverixSpamRule, () => Promise<boolean>> = {
		repeat: async () => {
			const text = repeat.enabled ? soverixRepeatText(repeatable, repeat.min_length) : null;
			if (text === null) return false;
			const hash = createHash('sha256').update(text).digest('hex').slice(0, 32);
			return (await countRecent(`svx:mp:repeat:${owner}:${hash}`, repeat.seconds, member)) >= repeat.count;
		},
		flood: async () =>
			flood.enabled && (await countRecent(`svx:mp:flood:${owner}`, flood.seconds, member)) >= flood.messages,
		mentions: async () =>
			mentions.enabled && content !== null && (await countMentions(content, mentions.max)) > mentions.max,
	};
	const broken = await Promise.all(
		(Object.keys(rules) as Array<SoverixSpamRule>).map(async (rule) => {
			try {
				return (await rules[rule]()) ? [rule] : [];
			} catch (error) {
				Logger.error({error, guildId: guildId.toString(), rule}, 'A spam rule failed, the message is let through');
				return [];
			}
		}),
	);
	return broken.flat();
}

/** One warning for one wave, even when it breaks both the flood and the repeat rule. */
export async function claimSoverixWavePunishment(
	guildId: GuildID,
	userId: UserID,
	action: 'warn' | 'timeout',
): Promise<boolean> {
	return await getKVClient().setnx(`svx:mp:punished:${guildId}:${userId}:${action}`, '1', WAVE_SECONDS);
}

export interface SoverixWave {
	count: number;
	channelIds: Array<string>;
	outcome: SoverixWordFilterOutcome | null;
}

const waveKeys = (id: string) =>
	[`svx:mp:wave-count:${id}`, `svx:mp:wave-channels:${id}`, `svx:mp:wave-outcome:${id}`] as const;

/** Adds a message to the wave of the member. `isNew`: this message started it. */
export async function addToSoverixWave(
	guildId: GuildID,
	userId: UserID,
	rule: SoverixSpamRule,
	channelId: ChannelID,
	outcome: SoverixWordFilterOutcome | null,
): Promise<{id: string; isNew: boolean}> {
	const kv = getKVClient();
	const key = `svx:mp:wave:${guildId}:${userId}:${rule}`;
	const own = randomUUID();
	let isNew = await kv.setnx(key, own, WAVE_SECONDS);
	const running = isNew ? own : await kv.get(key);
	// It ended between the two commands.
	if (running === null) isNew = await kv.setnx(key, own, WAVE_SECONDS);
	const id = running ?? own;
	const [count, channels, result] = waveKeys(id);
	await Promise.all([kv.incr(count), kv.sadd(channels, channelId.toString())]);
	await Promise.all([
		kv.expire(count, WAVE_TTL_SECONDS),
		kv.expire(channels, WAVE_TTL_SECONDS),
		outcome ? kv.setex(result, WAVE_TTL_SECONDS, JSON.stringify(outcome)) : null,
	]);
	return {id, isNew};
}

/** For the log, after the wave. */
export async function readSoverixWave(id: string): Promise<SoverixWave> {
	const kv = getKVClient();
	const [count, channels, result] = waveKeys(id);
	const [messages, channelIds, outcome] = await Promise.all([kv.get(count), kv.smembers(channels), kv.get(result)]);
	return {
		count: Math.max(1, Number(messages ?? 1)),
		channelIds,
		outcome: outcome ? (JSON.parse(outcome) as SoverixWordFilterOutcome) : null,
	};
}
