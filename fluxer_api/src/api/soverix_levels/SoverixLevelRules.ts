// SPDX-License-Identifier: AGPL-3.0-or-later

import {createHash} from 'node:crypto';
import {ChannelTypes, MessageTypes} from '@fluxer/constants/src/ChannelConstants';
import {FLUXER_EPOCH} from '@fluxer/constants/src/Core';
import type {SoverixLevelTuning} from '@fluxer/constants/src/SoverixLevelConstants';

/* Pure rules of LevelUP, no I/O: everything here is unit tested. */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Milliseconds since the Unix epoch encoded in a snowflake. */
export function snowflakeMs(id: bigint): number {
	return Number(id >> 22n) + FLUXER_EPOCH;
}

export function isOldEnough(id: bigint, minDays: number, nowMs: number): boolean {
	return nowMs - snowflakeMs(id) >= minDays * DAY_MS;
}

/** Text channels of a guild where messages count. DMs, group DMs and personal notes never do. */
const COUNTED_CHANNEL_TYPES: ReadonlySet<number> = new Set([
	ChannelTypes.GUILD_TEXT,
	ChannelTypes.GUILD_ANNOUNCEMENT,
	ChannelTypes.ANNOUNCEMENT_THREAD,
	ChannelTypes.PUBLIC_THREAD,
	ChannelTypes.PRIVATE_THREAD,
	ChannelTypes.GUILD_VOICE,
	ChannelTypes.GUILD_STAGE_VOICE,
	ChannelTypes.GUILD_FORUM,
	ChannelTypes.GUILD_MEDIA,
]);

export function isCountedChannel(channel: {type: number; guildId: unknown}): boolean {
	return channel.guildId !== null && channel.guildId !== undefined && COUNTED_CHANNEL_TYPES.has(channel.type);
}

/** Only messages people write. System messages and everything else have their own types. */
export function isCountedMessageType(type: number): boolean {
	return type === MessageTypes.DEFAULT || type === MessageTypes.REPLY;
}

export interface UserGateInput {
	id: bigint;
	isBot: boolean;
	emailVerified: boolean;
}

export function isEligibleUser(user: UserGateInput, tuning: SoverixLevelTuning, nowMs: number): boolean {
	return !user.isBot && user.emailVerified && isOldEnough(user.id, tuning.min_account_age_days, nowMs);
}

/** `/command …` as plain text: an old client sent a command the server does not know. Never counts. */
const SLASH_COMMAND = /^\/[a-z]/i;

// eslint-disable-next-line fluxer/no-message-syntax-scan -- only takes the ids and mentions out of the XP length, nothing is rendered
const CUSTOM_EMOJI = /<a?:[\w~-]{1,64}:\d{1,20}>/g;
// eslint-disable-next-line fluxer/no-message-syntax-scan -- only takes the ids and mentions out of the XP length, nothing is rendered
const MENTION = /<(?:@[!&]?|#)\d{1,20}>|@everyone|@here/g;
const LINK = /\b[a-z][a-z0-9+.-]{1,20}:\/\/\S+|\bwww\.\S+/gi;
const SHORTCODE = /:[\w+-]{1,64}:/g;
const PICTOGRAPHIC = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u200d|\ufe0f|\u20e3/gu;

/** The text that counts: without emojis, mentions and links, spaces collapsed. */
export function countedText(content: string): string {
	return content
		.normalize('NFKC')
		.replace(CUSTOM_EMOJI, ' ')
		.replace(MENTION, ' ')
		.replace(LINK, ' ')
		.replace(SHORTCODE, ' ')
		.replace(PICTOGRAPHIC, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

const WORD = /[\p{L}\p{N}]/u;

export interface ContentCheck {
	/** Under the minimum (or a slash command): the message gives no XP. */
	short: boolean;
	/** Hash for the repeat check, '' when there is no text. Only the hash is kept, never the content. */
	hash: string;
}

export function checkContent(
	content: string | null,
	hasMedia: boolean,
	tuning: Pick<SoverixLevelTuning, 'min_content_chars' | 'min_content_words'>,
): ContentCheck {
	const raw = content ?? '';
	if (SLASH_COMMAND.test(raw.trimStart())) return {short: true, hash: ''};
	const text = countedText(raw);
	const chars = [...text.replace(/\s/g, '')].length;
	const words = text.split(' ').filter((word) => WORD.test(word)).length;
	const long = chars >= tuning.min_content_chars || words >= tuning.min_content_words;
	return {short: !(long || hasMedia), hash: repeatHash(text)};
}

/** Case, punctuation and spacing do not make a message new. */
export function repeatHash(text: string): string {
	const letters = text
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, '')
		.trim();
	if (letters === '') return '';
	return createHash('sha256').update(letters).digest('base64url').slice(0, 22);
}

export function rollMessageXp(tuning: Pick<SoverixLevelTuning, 'msg_xp_min' | 'msg_xp_max'>, random = Math.random) {
	const span = tuning.msg_xp_max - tuning.msg_xp_min + 1;
	return tuning.msg_xp_min + Math.min(span - 1, Math.floor(random() * span));
}

/** YYYYMMDD of a UTC day. */
export function utcDay(nowMs: number): string {
	return new Date(nowMs).toISOString().slice(0, 10).replaceAll('-', '');
}

/** YYYYMMDDHH, UTC. */
export function utcHour(nowMs: number): string {
	return new Date(nowMs).toISOString().slice(0, 13).replace(/[-T]/g, '');
}

/** The daily counters go one hour after the next UTC midnight (the hour covers clock skew between processes). */
export function dayExpiresAt(nowMs: number): number {
	const midnight = Math.floor(nowMs / DAY_MS + 1) * DAY_MS;
	return Math.floor(midnight / 1000) + 3600;
}

export function lastUtcDays(nowMs: number, count: number): Array<string> {
	return Array.from({length: count}, (_, index) => utcDay(nowMs - index * DAY_MS));
}

export function lastUtcHours(nowMs: number, count: number): Array<string> {
	return Array.from({length: count}, (_, index) => utcHour(nowMs - index * 60 * 60 * 1000));
}

/*
 * Leaderboard score: XP in the high part, and in the low part how early the total was reached, so that on a tie
 * the earlier total ranks higher. Exact up to 2^23 XP (8.3 M) and 34 years after the Soverix epoch; a day gives
 * at most 1360 XP with the default tuning, so that is far away.
 */
export const SOVERIX_LEVEL_EPOCH_MS = Date.UTC(2026, 11, 1);
const TIME_BITS = 2 ** 30;
export const SOVERIX_LEVEL_MAX_SCORED_XP = 2 ** 23 - 1;

export function leaderboardScore(totalXp: number, reachedAt: Date): number {
	const seconds = Math.floor((reachedAt.getTime() - SOVERIX_LEVEL_EPOCH_MS) / 1000);
	const clamped = Math.min(TIME_BITS - 1, Math.max(0, seconds));
	return Math.min(totalXp, SOVERIX_LEVEL_MAX_SCORED_XP) * TIME_BITS + (TIME_BITS - 1 - clamped);
}

export function xpOfScore(score: number): number {
	return Math.floor(score / TIME_BITS);
}

/** What the voice tick knows of one connection. The four flags come from the gateway (Soverix addition). */
export interface VoiceStateInput {
	userId: string;
	mute?: boolean;
	deaf?: boolean;
	selfMute?: boolean;
	selfDeaf?: boolean;
	stageRole?: 'speaker' | 'audience';
}

/** An older gateway does not send the flags: then nobody gets voice XP (fail closed). */
export function hasVoiceFlags(state: VoiceStateInput): boolean {
	return (
		typeof state.mute === 'boolean' &&
		typeof state.deaf === 'boolean' &&
		typeof state.selfMute === 'boolean' &&
		typeof state.selfDeaf === 'boolean'
	);
}

export function isDeafened(state: VoiceStateInput): boolean {
	return state.deaf === true || state.selfDeaf === true;
}

/** The connection itself may earn: not muted or deafened by anyone, and not a stage listener. */
export function canEarnInVoice(state: VoiceStateInput): boolean {
	if (!hasVoiceFlags(state)) return false;
	if (state.stageRole === 'audience') return false;
	return !state.mute && !state.selfMute && !isDeafened(state);
}

/**
 * Who earns this minute in one channel. `eligible` says whether a user may earn at all (account, not a bot, not
 * excluded). Someone else eligible, who is not deafened, must be in the channel too. A user with two connections
 * earns once.
 */
export function voiceEarners(states: Array<VoiceStateInput>, eligible: (userId: string) => boolean): Array<string> {
	// Stage listeners come without flags from the gateway; they are listening, so they count as an audience.
	const listens = (state: VoiceStateInput) =>
		state.stageRole === 'audience' || (hasVoiceFlags(state) && !isDeafened(state));
	const listeners = new Set(
		states.filter((state) => listens(state) && eligible(state.userId)).map((state) => state.userId),
	);
	const earners = new Set<string>();
	for (const state of states) {
		if (!canEarnInVoice(state) || !eligible(state.userId)) continue;
		const someoneElse = [...listeners].some((userId) => userId !== state.userId);
		if (someoneElse) earners.add(state.userId);
	}
	return [...earners];
}
