// SPDX-License-Identifier: AGPL-3.0-or-later

import {SOVERIX_WORD_FILTER_EXCERPT_MAX_LENGTH} from '@fluxer/constants/src/SoverixWordFilterConstants';

/*
 * The part of a message that broke a rule, as it was written. The matcher works on normalized forms, which have no way
 * back to the original letters, so this narrows the original text down until nothing more can be left out.
 */

/** Emojis, mentions, words, spaces and other symbols. A piece is never cut in two. */
// biome-ignore format: the lint exception covers one line
// eslint-disable-next-line fluxer/no-message-syntax-scan -- shortens the text for a log line, nothing is rendered
const PIECE = /<a?:\w+:\d+>|<(?:@[!&]?|#|\/[^:>]*:|t:)\d+(?::\w+)?>|[\p{L}\p{N}\p{M}]+|\s+|[^\p{L}\p{N}\p{M}\s<]+|</gu;
const EMOJI = /<a?(:\w+:)\d+>/gu;

/** The smallest number from `low` to `high` that passes. `high` is known to pass. */
function lowest(low: number, high: number, passes: (value: number) => boolean): number {
	let [from, to] = [low, high];
	while (from < to) {
		const middle = Math.floor((from + to) / 2);
		if (passes(middle)) to = middle;
		else from = middle + 1;
	}
	return to;
}

/** `matches` tells whether a part of the text still breaks the rule. Null when even the whole text does not. */
export function soverixWordFilterExcerpt(text: string, matches: (part: string) => boolean): string | null {
	if (!matches(text)) return null;
	const pieces = text.match(PIECE) ?? [];
	const end = lowest(1, pieces.length, (count) => matches(pieces.slice(0, count).join('')));
	const kept = lowest(1, end, (count) => matches(pieces.slice(end - count, end).join('')));
	const found = pieces
		.slice(end - kept, end)
		.join('')
		.replace(EMOJI, '$1')
		.replace(/\s+/gu, ' ')
		.replace(/\p{C}/gu, '')
		.trim();
	const characters = Array.from(found);
	if (characters.length <= SOVERIX_WORD_FILTER_EXCERPT_MAX_LENGTH) return found || null;
	return `${characters.slice(0, SOVERIX_WORD_FILTER_EXCERPT_MAX_LENGTH - 1).join('')}\u2026`;
}
