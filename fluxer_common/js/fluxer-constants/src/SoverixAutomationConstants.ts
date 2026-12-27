// SPDX-License-Identifier: AGPL-3.0-or-later

/** Soverix community automation (welcome and goodbye messages). Shared by the API and the web client. */

export const SOVERIX_AUTOMATION_TEXT_MAX_LENGTH = 1000;

/** Longest message after the placeholders are filled in. */
export const SOVERIX_AUTOMATION_MESSAGE_MAX_LENGTH = 2000;

/** A longer queue than this is noted once in the audit log of the community. */
export const SOVERIX_AUTOMATION_QUEUE_WARNING = 200;

export const SOVERIX_AUTOMATION_MODULES = ['welcome', 'goodbye'] as const;
export type SoverixAutomationModule = (typeof SOVERIX_AUTOMATION_MODULES)[number];

export const SOVERIX_AUTOMATION_PLACEHOLDERS = ['user', 'username', 'server', 'membercount'] as const;
export type SoverixAutomationPlaceholder = (typeof SOVERIX_AUTOMATION_PLACEHOLDERS)[number];

/** Audit log change keys (action GUILD_UPDATE). */
export const SOVERIX_AUTOMATION_QUEUE_AUDIT_KEY = 'soverix_automation_queue_length';

export function soverixAutomationAuditKey(
	module: SoverixAutomationModule,
	field: 'enabled' | 'channel_id' | 'text' | 'test',
) {
	return `soverix_${module}_${field}`;
}

export const SoverixAutomationErrorCodes = {
	FEATURE_DISABLED: 'SOVERIX_AUTOMATION_DISABLED',
	INCOMPLETE: 'SOVERIX_AUTOMATION_INCOMPLETE',
	CHANNEL_UNAVAILABLE: 'SOVERIX_AUTOMATION_CHANNEL_UNAVAILABLE',
	CHANNEL_FORBIDDEN: 'SOVERIX_AUTOMATION_CHANNEL_FORBIDDEN',
	LINK_UNAVAILABLE: 'SOVERIX_AUTOMATION_LINK_UNAVAILABLE',
	SENDER_INVALID: 'SOVERIX_AUTOMATION_SENDER_INVALID',
} as const;

const PLACEHOLDER_PATTERN = new RegExp(`\\{(${SOVERIX_AUTOMATION_PLACEHOLDERS.join('|')})\\}`, 'gu');
// eslint-disable-next-line fluxer/no-message-syntax-scan -- a settings template: every link in it is checked, also in code
const CHANNEL_LINK_PATTERN = /<#(\d{1,20})>/gu;
const MARKDOWN_PATTERN = /[[\]()\\*_~`@#\-|:<>]/gu;

/** Names are typed by users: they must not format, mention, link or break the line of the message. */
export function escapeSoverixAutomationName(name: string): string {
	return name
		.replace(/\s+/gu, ' ')
		.replace(MARKDOWN_PATTERN, '\\$&')
		.replace(/(?<=[A-Za-z0-9.])\./gu, '\\.');
}

/** One pass, so a name that looks like a placeholder is never filled in again. */
export function renderSoverixAutomationText(
	template: string,
	values: Readonly<Record<SoverixAutomationPlaceholder, string>>,
): string {
	const text = template.replace(PLACEHOLDER_PATTERN, (_match, key: SoverixAutomationPlaceholder) => values[key]);
	return Array.from(text).slice(0, SOVERIX_AUTOMATION_MESSAGE_MAX_LENGTH).join('');
}

/** Ids of the channels the text links to (`<#id>`), without duplicates. */
export function soverixAutomationChannelLinks(template: string): Array<string> {
	return [...new Set(Array.from(template.matchAll(CHANNEL_LINK_PATTERN), (match) => match[1]!))];
}
