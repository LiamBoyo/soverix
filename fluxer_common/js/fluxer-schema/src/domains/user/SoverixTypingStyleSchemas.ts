// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SOVERIX_TYPING_ANIMATIONS,
	SOVERIX_TYPING_STYLE_MAX_EMOJIS,
	SOVERIX_TYPING_VERBS,
	type SoverixTypingAnimation,
	type SoverixTypingVerb,
} from '@fluxer/constants/src/SoverixTypingStyleConstants';
import {isValidSingleUnicodeEmoji} from '@fluxer/schema/src/primitives/EmojiValidators';
import {SnowflakeType} from '@fluxer/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

/** One emoji of a typing style as the clients get it: a custom emoji by id, or a Unicode emoji. */
export type SoverixTypingStyleEmoji = {id: string; animated: boolean} | {name: string};

/** Sent as `soverix_typing_style` on TYPING_START. null means the default indicator. */
export interface SoverixTypingStyle {
	emojis: Array<SoverixTypingStyleEmoji>;
	animation: SoverixTypingAnimation;
	verb: SoverixTypingVerb;
}

const EmojiRequest = z.union([
	z.object({id: SnowflakeType}).strict(),
	z.object({name: z.string().min(1).max(64).refine(isValidSingleUnicodeEmoji, 'Not a single Unicode emoji')}).strict(),
]);

export const SoverixTypingStyleRequest = z.object({
	emojis: z.array(EmojiRequest).max(SOVERIX_TYPING_STYLE_MAX_EMOJIS),
	animation: z.enum(SOVERIX_TYPING_ANIMATIONS),
	verb: z.enum(SOVERIX_TYPING_VERBS),
});
export type SoverixTypingStyleRequest = z.infer<typeof SoverixTypingStyleRequest>;

/** Both fields are optional: a missing field stays as it is. `style: null` resets to the default indicator. */
export const SoverixTypingStyleUpdateRequest = z.object({
	style: SoverixTypingStyleRequest.nullable().optional(),
	show_others: z.boolean().optional(),
});
export type SoverixTypingStyleUpdateRequest = z.infer<typeof SoverixTypingStyleUpdateRequest>;
/** What a client sends: snowflakes as strings. */
export type SoverixTypingStyleUpdateBody = z.input<typeof SoverixTypingStyleUpdateRequest>;

export interface SoverixOwnTypingStyleResponse {
	style: SoverixTypingStyle | null;
	/** Whether this user sees the custom typing indicators of others. On by default. */
	show_others: boolean;
}
