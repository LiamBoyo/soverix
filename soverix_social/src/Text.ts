// SPDX-License-Identifier: AGPL-3.0-or-later

/** Counts Unicode code points, so an emoji or accented letter counts as one character. */
export function textLength(text: string): number {
	let length = 0;
	for (const _ of text) {
		length += 1;
	}
	return length;
}
