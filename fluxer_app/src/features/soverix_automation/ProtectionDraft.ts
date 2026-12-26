// SPDX-License-Identifier: AGPL-3.0-or-later

import {newWordId, type ParsedWords} from '@app/features/soverix_automation/WordFilterDraft';
import {SOVERIX_PROTECTION_ENTRY_MAX_LENGTH} from '@fluxer/constants/src/SoverixProtectionConstants';
import type {
	SoverixProtectionResponse,
	SoverixProtectionUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixProtectionSchemas';

export type ProtectionList = 'blocked' | 'allowed' | 'partners';

/** A site or a partner. One that was not saved yet has an id from newWordId, and its label is what was typed. */
export interface ProtectionEntry {
	id: string;
	label: string;
}

/** The settings as the editor shows them. */
export type ProtectionDraft = Omit<SoverixProtectionResponse, ProtectionList> &
	Record<ProtectionList, ReadonlyArray<ProtectionEntry>>;

/** The lists only as differences, see SoverixProtectionUpdateRequest. */
export function toProtectionBody(saved: ProtectionDraft, draft: ProtectionDraft): SoverixProtectionUpdateBody {
	const changesOf = (list: ProtectionList) => {
		const before = new Set(saved[list].map(({id}) => id));
		const kept = new Set(draft[list].map(({id}) => id));
		return {
			add: draft[list].filter(({id}) => !before.has(id)).map(({label}) => label),
			remove: saved[list].filter(({id}) => !kept.has(id)).map(({id}) => id),
		};
	};
	return {
		enabled: draft.enabled,
		log_channel_id: draft.log_channel_id,
		timeout_minutes: draft.timeout_minutes,
		exempt_moderators: draft.exempt_moderators,
		exempt_role_ids: [...draft.exempt_role_ids].sort(),
		exempt_channel_ids: [...draft.exempt_channel_ids].sort(),
		flood: draft.flood,
		repeat: draft.repeat,
		mentions: draft.mentions,
		invites: draft.invites,
		pages: draft.pages,
		blocked: changesOf('blocked'),
		allowed: changesOf('allowed'),
		partners: changesOf('partners'),
	};
}

export const isProtectionChanged = (saved: ProtectionDraft, draft: ProtectionDraft): boolean =>
	JSON.stringify(toProtectionBody(saved, draft)) !== JSON.stringify(toProtectionBody(saved, saved));

/** Splits a pasted list of links. Whether they are good is for the API to say, when they are saved. */
export function parseProtectionEntries(
	text: string,
	existing: ReadonlyArray<ProtectionEntry>,
	limit: number,
): ParsedWords {
	const known = new Set(existing.map(({label}) => label));
	const result: ParsedWords = {words: [], skipped: 0, refused: []};
	for (const entry of text.split(/[\s,;]+/u).filter(Boolean)) {
		if (known.has(entry)) result.skipped += 1;
		else if (entry.length > SOVERIX_PROTECTION_ENTRY_MAX_LENGTH || existing.length + result.words.length >= limit) {
			result.refused.push(entry);
		} else {
			known.add(entry);
			result.words.push(entry);
		}
	}
	return result;
}

export const newProtectionEntry = (label: string): ProtectionEntry => ({id: newWordId(), label});
