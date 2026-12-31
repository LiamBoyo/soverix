// SPDX-License-Identifier: AGPL-3.0-or-later

import SessionManager from '@app/features/platform/state/AuthSession';
import AppStorage from '@app/features/platform/state/PersistentStorage';

/* What somebody has written into a form without sending it. It never leaves the device. */

const STORAGE_KEY = 'SoverixApplications:drafts:v1';
const MAX_AGE_MS = 30 * 86_400_000;

/** By the id of the question: they stay when the community changes the others. */
export type DraftAnswers = Record<string, string | Array<string>>;
type Drafts = Record<string, {answers: DraftAnswers; saved_at: number}>;

const keyOf = (guildId: string) => `${SessionManager.userId}:${guildId}`;

function readDrafts(): Drafts {
	const stored = AppStorage.getJSON<Drafts>(STORAGE_KEY);
	if (!stored || typeof stored !== 'object') return {};
	const oldest = Date.now() - MAX_AGE_MS;
	return Object.fromEntries(Object.entries(stored).filter(([, draft]) => draft?.saved_at > oldest));
}

function writeDrafts(drafts: Drafts): void {
	if (Object.keys(drafts).length === 0) AppStorage.removeItem(STORAGE_KEY);
	else AppStorage.setJSON(STORAGE_KEY, drafts);
}

export const loadApplicationDraft = (guildId: string): DraftAnswers => readDrafts()[keyOf(guildId)]?.answers ?? {};

export function saveApplicationDraft(guildId: string, answers: DraftAnswers): void {
	const {[keyOf(guildId)]: _old, ...others} = readDrafts();
	const isEmpty = Object.values(answers).every((answer) => answer.length === 0);
	writeDrafts(isEmpty ? others : {...others, [keyOf(guildId)]: {answers, saved_at: Date.now()}});
}

/** Also for the drafts of other forms: too old ones go away without anybody opening them. */
export function dropOldApplicationDrafts(): void {
	if (AppStorage.getJSON<Drafts>(STORAGE_KEY)) writeDrafts(readDrafts());
}
