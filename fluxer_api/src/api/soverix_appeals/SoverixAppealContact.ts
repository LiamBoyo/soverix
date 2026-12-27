// SPDX-License-Identifier: AGPL-3.0-or-later

import {resolveContactEmails} from '@app/api/instance/ContactEmails';
import {Logger} from '@app/api/Logger';
import {readOptionalEnv} from '@app/api/utils/IntegerOptions';

/*
 * Where people appeal on Soverix. Upstream ignores its FLUXER_CONTACT_ addresses on a self-hosted instance, and they
 * also drive billing alerts, reply addresses and payment errors. These two settings reach the appeal texts only.
 * With neither set, everything stays as upstream has it.
 */
export const SOVERIX_APPEALS_EMAIL_ENV = 'FLUXER_SOVERIX_APPEALS_EMAIL';
export const SOVERIX_APPEALS_FORM_URL_ENV = 'FLUXER_SOVERIX_APPEALS_FORM_URL';

const EMAIL_PATTERN = /^[^\s@<>()[\]]+@[^\s@<>()[\]]+\.[^\s@<>()[\]]+$/;
const warned = new Set<string>();

function isHttpsUrl(value: string): boolean {
	return URL.canParse(value) && new URL(value).protocol === 'https:';
}

/** A wrong value must not break sign-in, where these are read: it is logged once and counts as not set. */
function readSetting(name: string, isValid: (value: string) => boolean): string | null {
	const value = readOptionalEnv(name)?.trim();
	if (!value) return null;
	if (isValid(value)) return value;
	if (!warned.has(name)) {
		warned.add(name);
		Logger.warn({name}, 'Ignoring an appeals setting that is not valid');
	}
	return null;
}

export function resolveSoverixAppealsEmail(): string | null {
	return readSetting(SOVERIX_APPEALS_EMAIL_ENV, (value) => EMAIL_PATTERN.test(value));
}

/** Shown next to the email address, never without one. */
export function resolveSoverixAppealsFormUrl(): string | null {
	return readSetting(SOVERIX_APPEALS_FORM_URL_ENV, isHttpsUrl);
}

/** Whether the appeals address in use is the one of Soverix, not an upstream one. */
export function usesSoverixAppealsEmail(): boolean {
	return !resolveContactEmails().appealsEmail && resolveSoverixAppealsEmail() !== null;
}

export function resolveAppealsEmail(): string | null {
	return resolveContactEmails().appealsEmail ?? resolveSoverixAppealsEmail();
}
