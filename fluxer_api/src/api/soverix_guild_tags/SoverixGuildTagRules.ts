// SPDX-License-Identifier: AGPL-3.0-or-later

/** Seeded into the blocklist once. Staff can remove entries in the Admin Panel. */
export const SOVERIX_GUILD_TAG_RESERVED: ReadonlyArray<string> = [
	'SVRX',
	'SOVX',
	'STAF',
	'MOD',
	'MODS',
	'ADMN',
	'ADM',
	'FLUX',
	'OWNR',
	'DEV',
	'BOT',
	'SYS',
];

export const SOVERIX_GUILD_TAG_BLOCK_MODES = ['exact', 'contains'] as const;
export type SoverixGuildTagBlockMode = (typeof SOVERIX_GUILD_TAG_BLOCK_MODES)[number];

export interface SoverixGuildTagBlockEntry {
	phrase: string;
	mode: SoverixGuildTagBlockMode;
}

const LOOKALIKES: Readonly<Record<string, string>> = {
	'0': 'O',
	'1': 'I',
	'2': 'Z',
	'3': 'E',
	'4': 'A',
	'5': 'S',
	'6': 'G',
	'7': 'T',
	'8': 'B',
	'9': 'G',
	L: 'I',
};

/** Folds lookalike characters. Only for comparing two folded values, never for display. */
export function foldSoverixGuildTag(value: string): string {
	return Array.from(value.toUpperCase(), (char) => LOOKALIKES[char] ?? char).join('');
}

export function isSoverixGuildTagBlocked(tag: string, entries: ReadonlyArray<SoverixGuildTagBlockEntry>): boolean {
	const folded = foldSoverixGuildTag(tag);
	return entries.some((entry) => {
		const phrase = foldSoverixGuildTag(entry.phrase);
		return entry.mode === 'contains' ? folded.includes(phrase) : folded === phrase;
	});
}
