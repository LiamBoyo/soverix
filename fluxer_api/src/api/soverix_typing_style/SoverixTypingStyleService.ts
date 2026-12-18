// SPDX-License-Identifier: AGPL-3.0-or-later

import {createEmojiID, type UserID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import {getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {
	typingStyleEmojiUnavailableError,
	typingStylesDisabledError,
} from '@app/api/soverix_typing_style/SoverixTypingStyleErrors';
import {soverixTypingStyleRepository as styles} from '@app/api/soverix_typing_style/SoverixTypingStyleRepository';
import type {SoverixTypingStyleRow} from '@app/api/soverix_typing_style/SoverixTypingStyleTables';
import {
	isSoverixTypingAnimation,
	isSoverixTypingVerb,
	SOVERIX_TYPING_DEFAULT_ANIMATION,
	SOVERIX_TYPING_DEFAULT_VERB,
	SOVERIX_TYPING_STYLE_MAX_EMOJIS,
} from '@fluxer/constants/src/SoverixTypingStyleConstants';
import type {
	SoverixOwnTypingStyleResponse,
	SoverixTypingStyle,
	SoverixTypingStyleEmoji,
	SoverixTypingStyleRequest,
	SoverixTypingStyleUpdateRequest,
} from '@fluxer/schema/src/domains/user/SoverixTypingStyleSchemas';
import {isValidSingleUnicodeEmoji} from '@fluxer/schema/src/primitives/EmojiValidators';

/*
 * TYPING_START carries the typing style of its sender, so viewers need no extra request. Typing events are
 * frequent, so the styles and the instance switch are cached in this process. Another API process sees a
 * change after CACHE_TTL_MS at most.
 */
const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 10_000;

const styleCache = new Map<string, {style: SoverixTypingStyle | null; expiresAt: number}>();
let enabledCache: {enabled: boolean; expiresAt: number} | null = null;

export function clearSoverixTypingStyleCache(): void {
	styleCache.clear();
	enabledCache = null;
}

async function isEnabledCached(): Promise<boolean> {
	const now = Date.now();
	if (enabledCache && enabledCache.expiresAt > now) return enabledCache.enabled;
	const enabled = await styles.isEnabled();
	enabledCache = {enabled, expiresAt: now + CACHE_TTL_MS};
	return enabled;
}

function cacheStyle(userId: UserID, style: SoverixTypingStyle | null): void {
	const key = userId.toString();
	styleCache.delete(key);
	if (styleCache.size >= CACHE_MAX_ENTRIES) {
		const oldest = styleCache.keys().next().value;
		if (oldest !== undefined) styleCache.delete(oldest);
	}
	styleCache.set(key, {style, expiresAt: Date.now() + CACHE_TTL_MS});
}

function parseEmoji(value: unknown): SoverixTypingStyleEmoji | null {
	if (typeof value !== 'object' || value === null) return null;
	const record = value as Record<string, unknown>;
	if (typeof record.id === 'string' && /^\d{1,20}$/.test(record.id)) {
		return {id: record.id, animated: record.animated === true};
	}
	if (typeof record.name === 'string' && isValidSingleUnicodeEmoji(record.name)) return {name: record.name};
	return null;
}

/** Reads a stored style. Anything broken or unknown counts as the default indicator. */
export function parseSoverixTypingStyle(text: string | null): SoverixTypingStyle | null {
	if (!text) return null;
	try {
		const value = JSON.parse(text) as Record<string, unknown>;
		if (!isSoverixTypingVerb(value.verb) || !isSoverixTypingAnimation(value.animation)) return null;
		if (!Array.isArray(value.emojis) || value.emojis.length > SOVERIX_TYPING_STYLE_MAX_EMOJIS) return null;
		const emojis = value.emojis.map(parseEmoji);
		if (emojis.some((emoji) => emoji === null)) return null;
		return {emojis: emojis as Array<SoverixTypingStyleEmoji>, animation: value.animation, verb: value.verb};
	} catch {
		return null;
	}
}

/** The style that goes out on TYPING_START. Never throws: typing must work even when this fails. */
export async function getSoverixTypingStyleForDispatch(userId: UserID): Promise<SoverixTypingStyle | null> {
	try {
		if (!(await isEnabledCached())) return null;
		const cached = styleCache.get(userId.toString());
		if (cached && cached.expiresAt > Date.now()) return cached.style;
		const style = parseSoverixTypingStyle((await styles.getRow(userId))?.style ?? null);
		cacheStyle(userId, style);
		return style;
	} catch (error) {
		Logger.warn({error, userId}, 'Could not read the Soverix typing style');
		return null;
	}
}

export async function assertSoverixTypingStylesEnabled(): Promise<void> {
	if (!(await styles.isEnabled())) throw typingStylesDisabledError();
}

function mapOwn(row: SoverixTypingStyleRow | null): SoverixOwnTypingStyleResponse {
	return {style: parseSoverixTypingStyle(row?.style ?? null), show_others: row?.show_others ?? true};
}

export async function getOwnSoverixTypingStyle(userId: UserID): Promise<SoverixOwnTypingStyleResponse> {
	return mapOwn(await styles.getRow(userId));
}

/** Checks the emojis and fills in what the server knows. Custom emojis must come from a guild of the user. */
async function resolveStyle(userId: UserID, request: SoverixTypingStyleRequest): Promise<SoverixTypingStyle | null> {
	const guildRepository = getGuildRepository();
	const emojis: Array<SoverixTypingStyleEmoji> = [];
	for (const [index, emoji] of request.emojis.entries()) {
		if ('name' in emoji) {
			emojis.push({name: emoji.name});
			continue;
		}
		const found = await guildRepository.getEmojiById(createEmojiID(emoji.id));
		if (!found || !(await guildRepository.getMember(found.guildId, userId))) {
			throw typingStyleEmojiUnavailableError(index);
		}
		emojis.push({id: found.id.toString(), animated: found.isAnimated});
	}
	// Without emojis the default dots stay, so the animation means nothing.
	const animation = emojis.length > 0 ? request.animation : SOVERIX_TYPING_DEFAULT_ANIMATION;
	if (emojis.length === 0 && request.verb === SOVERIX_TYPING_DEFAULT_VERB) return null;
	return {emojis, animation, verb: request.verb};
}

export async function updateOwnSoverixTypingStyle(
	userId: UserID,
	request: SoverixTypingStyleUpdateRequest,
): Promise<SoverixOwnTypingStyleResponse> {
	const current = await styles.getRow(userId);
	let style: SoverixTypingStyle | null = null;
	if (request.style === undefined) style = parseSoverixTypingStyle(current?.style ?? null);
	else if (request.style !== null) style = await resolveStyle(userId, request.style);
	const showOthers = request.show_others ?? current?.show_others ?? true;
	if (style === null && showOthers) {
		await styles.deleteRow(userId);
	} else {
		await styles.upsertRow({
			user_id: userId,
			style: style === null ? null : JSON.stringify(style),
			show_others: showOthers,
			updated_at: new Date(),
		});
	}
	cacheStyle(userId, style);
	return {style, show_others: showOthers};
}

/** Account deletion (GDPR): the row goes with the account. */
export async function deleteSoverixTypingStyle(userId: UserID): Promise<void> {
	await styles.deleteRow(userId);
	styleCache.delete(userId.toString());
}

export async function setSoverixTypingStylesEnabled(enabled: boolean): Promise<void> {
	await styles.setEnabled(enabled);
	enabledCache = {enabled, expiresAt: Date.now() + CACHE_TTL_MS};
}
