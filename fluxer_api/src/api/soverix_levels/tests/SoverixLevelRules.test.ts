// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	canEarnInVoice,
	checkContent,
	countedText,
	dayExpiresAt,
	isCountedChannel,
	isCountedMessageType,
	isEligibleUser,
	isOldEnough,
	lastUtcDays,
	leaderboardScore,
	repeatHash,
	rollMessageXp,
	SOVERIX_LEVEL_EPOCH_MS,
	snowflakeMs,
	utcDay,
	utcHour,
	voiceEarners,
	xpOfScore,
} from '@app/api/soverix_levels/SoverixLevelRules';
import {ChannelTypes, MessageTypes} from '@fluxer/constants/src/ChannelConstants';
import {FLUXER_EPOCH} from '@fluxer/constants/src/Core';
import {
	findInvalidSoverixLevelTuning,
	soverixLevelProgress,
	soverixXpForNextLevel,
	SOVERIX_LEVEL_DEFAULT_TUNING as T,
} from '@fluxer/constants/src/SoverixLevelConstants';
import {describe, expect, test} from 'vitest';

const DAY = 24 * 60 * 60 * 1000;
const idAt = (ms: number) => BigInt(ms - FLUXER_EPOCH) << 22n;

describe('LevelUP curve', () => {
	test('needs 5L² + 50L + 100 XP for the next level', () => {
		expect([0, 1, 2, 10].map((level) => soverixXpForNextLevel(level, T))).toEqual([100, 155, 220, 1100]);
	});
	test('gives the level and its bounds of a total', () => {
		expect(soverixLevelProgress(0, T)).toEqual({level: 0, level_start_xp: 0, next_level_xp: 100});
		expect(soverixLevelProgress(99, T)).toEqual({level: 0, level_start_xp: 0, next_level_xp: 100});
		expect(soverixLevelProgress(100, T)).toEqual({level: 1, level_start_xp: 100, next_level_xp: 255});
		expect(soverixLevelProgress(255, T)).toEqual({level: 2, level_start_xp: 255, next_level_xp: 475});
	});
	test('checks a tuning', () => {
		expect(findInvalidSoverixLevelTuning({...T})).toBeNull();
		expect(findInvalidSoverixLevelTuning({...T, msg_xp_min: 20, msg_xp_max: 15})).toBe('msg_xp_max');
		expect(findInvalidSoverixLevelTuning({...T, msg_cooldown_s: 1.5})).toBe('msg_cooldown_s');
		expect(findInvalidSoverixLevelTuning({...T, min_guild_humans: 1})).toBe('min_guild_humans');
	});
	test('has no multiplier anywhere', () => {
		expect(Object.keys(T).some((key) => /mult|boost|bonus/i.test(key))).toBe(false);
	});
});

describe('LevelUP message rules', () => {
	test('counts guild text channels only', () => {
		expect(isCountedChannel({type: ChannelTypes.GUILD_TEXT, guildId: 1n})).toBe(true);
		expect(isCountedChannel({type: ChannelTypes.PUBLIC_THREAD, guildId: 1n})).toBe(true);
		expect(isCountedChannel({type: ChannelTypes.DM, guildId: null})).toBe(false);
		expect(isCountedChannel({type: ChannelTypes.GROUP_DM, guildId: null})).toBe(false);
		expect(isCountedChannel({type: ChannelTypes.DM_PERSONAL_NOTES, guildId: null})).toBe(false);
	});
	test('counts written messages only', () => {
		expect(isCountedMessageType(MessageTypes.DEFAULT)).toBe(true);
		expect(isCountedMessageType(MessageTypes.REPLY)).toBe(true);
		expect(isCountedMessageType(MessageTypes.RECIPIENT_ADD)).toBe(false);
		expect(isCountedMessageType(MessageTypes.CALL)).toBe(false);
	});
	test('takes emojis, mentions and links out', () => {
		expect(countedText('hi <@123> 😀😀 <:pog:456> https://x.y/z :smile: there')).toBe('hi there');
		expect(countedText('👨‍👩‍👧 ok')).toBe('ok');
	});
	test.each([
		['short', 'ok lol', false, true],
		['10 characters', 'abcdefghij', false, false],
		['3 words', 'a b c', false, false],
		['emojis only', '😀😀😀😀😀😀😀😀😀😀', false, true],
		['mentions do not count', '<@1> <@2> <@3> hi', false, true],
		['a link does not count', 'https://example.com/very/long/path', false, true],
		['a short text with a file', 'ok', true, false],
		['a slash command never counts', '/rank somebody please now', false, true],
	])('%s', (_name, content, media, short) => {
		expect(checkContent(content, media, T).short).toBe(short);
	});
	test('hashes the same message the same way, whatever the case and punctuation', () => {
		expect(repeatHash('Hello there!!')).toBe(repeatHash('hello   there'));
		expect(repeatHash('hello there')).not.toBe(repeatHash('hello where'));
		expect(repeatHash('!!!')).toBe('');
	});
	test('rolls 10 to 15 XP', () => {
		expect(rollMessageXp(T, () => 0)).toBe(10);
		expect(rollMessageXp(T, () => 0.999999)).toBe(15);
		for (let index = 0; index < 200; index++) {
			const xp = rollMessageXp(T);
			expect(xp >= 10 && xp <= 15).toBe(true);
		}
	});
	test('needs a 7 day old account with a verified email, and no bot', () => {
		const now = Date.UTC(2027, 0, 10);
		const old = {id: idAt(now - 8 * DAY), isBot: false, emailVerified: true};
		expect(isEligibleUser(old, T, now)).toBe(true);
		expect(isEligibleUser({...old, emailVerified: false}, T, now)).toBe(false);
		expect(isEligibleUser({...old, isBot: true}, T, now)).toBe(false);
		expect(isEligibleUser({...old, id: idAt(now - 6 * DAY)}, T, now)).toBe(false);
		expect(snowflakeMs(idAt(now))).toBe(now);
		expect(isOldEnough(idAt(now - 7 * DAY), 7, now)).toBe(true);
	});
});

describe('LevelUP days and scores', () => {
	test('uses UTC days', () => {
		const now = Date.UTC(2027, 2, 4, 23, 59, 30);
		expect(utcDay(now)).toBe('20270304');
		expect(utcHour(now)).toBe('2027030423');
		expect(dayExpiresAt(now)).toBe(Date.UTC(2027, 2, 5, 1) / 1000);
		expect(lastUtcDays(now, 3)).toEqual(['20270304', '20270303', '20270302']);
	});
	test('ranks more XP higher, and on a tie the earlier total', () => {
		const early = new Date(SOVERIX_LEVEL_EPOCH_MS + 1000);
		const late = new Date(SOVERIX_LEVEL_EPOCH_MS + 5000);
		expect(leaderboardScore(101, late)).toBeGreaterThan(leaderboardScore(100, early));
		expect(leaderboardScore(100, early)).toBeGreaterThan(leaderboardScore(100, late));
		expect(xpOfScore(leaderboardScore(12345, late))).toBe(12345);
		expect(Number.isSafeInteger(leaderboardScore(2 ** 23 - 1, new Date(SOVERIX_LEVEL_EPOCH_MS)))).toBe(true);
	});
});

describe('LevelUP voice rules', () => {
	const live = {mute: false, deaf: false, selfMute: false, selfDeaf: false};
	const everyone = () => true;

	test('pays nobody without the gateway flags (older gateway)', () => {
		expect(voiceEarners([{userId: 'a'}, {userId: 'b'}], everyone)).toEqual([]);
	});
	test('needs someone else who is not deafened', () => {
		expect(voiceEarners([{userId: 'a', ...live}], everyone)).toEqual([]);
		expect(
			voiceEarners(
				[
					{userId: 'a', ...live},
					{userId: 'b', ...live, selfDeaf: true},
				],
				everyone,
			),
		).toEqual([]);
		expect(
			voiceEarners(
				[
					{userId: 'a', ...live},
					{userId: 'b', ...live, selfMute: true},
				],
				everyone,
			),
		).toEqual(['a']);
		expect(
			voiceEarners(
				[
					{userId: 'a', ...live},
					{userId: 'b', ...live},
				],
				everyone,
			).sort(),
		).toEqual(['a', 'b']);
	});
	test('pays no one muted or deafened by anyone', () => {
		expect(canEarnInVoice({userId: 'a', ...live, selfMute: true})).toBe(false);
		expect(canEarnInVoice({userId: 'a', ...live, selfDeaf: true})).toBe(false);
		expect(canEarnInVoice({userId: 'a', ...live, mute: true})).toBe(false);
		expect(canEarnInVoice({userId: 'a', ...live, deaf: true})).toBe(false);
	});
	test('counts a user with two connections once, and not as their own partner', () => {
		expect(
			voiceEarners(
				[
					{userId: 'a', ...live},
					{userId: 'a', ...live},
				],
				everyone,
			),
		).toEqual([]);
		expect(
			voiceEarners(
				[
					{userId: 'a', ...live},
					{userId: 'a', ...live},
					{userId: 'b', ...live},
				],
				everyone,
			).sort(),
		).toEqual(['a', 'b']);
	});
	test('pays stage speakers but not the audience, which still counts as listeners', () => {
		const states = [
			{userId: 'speaker', ...live, stageRole: 'speaker' as const},
			{userId: 'listener', stageRole: 'audience' as const},
		];
		expect(voiceEarners(states, everyone)).toEqual(['speaker']);
	});
	test('needs the partner to be eligible too', () => {
		expect(
			voiceEarners(
				[
					{userId: 'a', ...live},
					{userId: 'bot', ...live},
				],
				(id) => id !== 'bot',
			),
		).toEqual([]);
	});
});
