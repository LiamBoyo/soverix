// SPDX-License-Identifier: AGPL-3.0-or-later

/** Soverix custom typing indicator. Shared by the API and the web client. */

export const SOVERIX_TYPING_STYLE_MAX_EMOJIS = 3;

/** Never remove or rename a key: stored styles refer to it. The client translates each one. */
export const SOVERIX_TYPING_VERBS = [
	'typing',
	'yapping',
	'venting',
	'oversharing',
	'barking',
	'babbling',
	'daydreaming',
	'meowing',
	'howling',
	'purring',
	'growling',
	'awooing',
	'chirping',
	'plotting',
] as const;
export type SoverixTypingVerb = (typeof SOVERIX_TYPING_VERBS)[number];

/** Never remove or rename a key: stored styles refer to it. */
export const SOVERIX_TYPING_ANIMATIONS = ['none', 'pulse', 'ring', 'wave'] as const;
export type SoverixTypingAnimation = (typeof SOVERIX_TYPING_ANIMATIONS)[number];

export const SOVERIX_TYPING_DEFAULT_VERB: SoverixTypingVerb = 'typing';
export const SOVERIX_TYPING_DEFAULT_ANIMATION: SoverixTypingAnimation = 'none';

export function isSoverixTypingVerb(value: unknown): value is SoverixTypingVerb {
	return typeof value === 'string' && (SOVERIX_TYPING_VERBS as ReadonlyArray<string>).includes(value);
}

export function isSoverixTypingAnimation(value: unknown): value is SoverixTypingAnimation {
	return typeof value === 'string' && (SOVERIX_TYPING_ANIMATIONS as ReadonlyArray<string>).includes(value);
}

export const SoverixTypingStyleErrorCodes = {
	FEATURE_DISABLED: 'SOVERIX_TYPING_STYLES_DISABLED',
	EMOJI_UNAVAILABLE: 'SOVERIX_TYPING_STYLE_EMOJI_UNAVAILABLE',
} as const;
