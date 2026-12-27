// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
	AuditLogDetailRow,
	AuditLogSentence,
	AuditLogTone,
} from '@app/features/guild/utils/guild_tabs/audit_log/AuditLogPresentationTypes';
import {
	readBoolean,
	readChange,
	readNumber,
	readSnowflake,
	readString,
	readStringArray,
} from '@app/features/guild/utils/guild_tabs/audit_log/AuditLogValues';
import type {AddRow} from '@app/features/soverix_automation/AutomationAuditLog';
import {
	type AutomationTextKey,
	automationDescriptor,
	automationText,
} from '@app/features/soverix_automation/AutomationMessages';
import {
	SOVERIX_CASE_AUDIT_KEYS as KEYS,
	SOVERIX_CASE_ACCESS_KEYS,
	SOVERIX_CASE_RETENTION_DAYS,
} from '@fluxer/constants/src/SoverixCaseConstants';
import type {GuildAuditLogEntryResponse} from '@fluxer/schema/src/domains/guild/GuildAuditLogSchemas';

const text = (value: string) => ({kind: 'text' as const, value});

/** The changes of the case log settings in a GUILD_UPDATE entry. */
export function addCaseRows(entry: GuildAuditLogEntryResponse, add: AddRow): void {
	const enabled = readBoolean(readChange(entry, KEYS.enabled)?.newValue);
	if (enabled !== null) add(KEYS.enabled, enabled ? 'add' : 'remove', enabled ? 'audit_cases_on' : 'audit_cases_off');
	const days = readNumber(readChange(entry, KEYS.retention_days)?.newValue);
	const known = SOVERIX_CASE_RETENTION_DAYS.find((value) => value === days);
	if (known) {
		add(KEYS.retention_days, 'neutral', 'audit_cases_retention', {
			length: text(automationText(`casesRetention_${known}`)),
		});
	}
	const logChannel = readChange(entry, KEYS.log_channel_id);
	if (logChannel) {
		const id = readSnowflake(logChannel.newValue);
		if (id === null) add(KEYS.log_channel_id, 'remove', 'audit_cases_log_none');
		else {
			add(KEYS.log_channel_id, 'neutral', 'audit_cases_log_channel', {
				channel: {kind: 'channel', id, recordedName: null, fallback: 'channel'},
			});
		}
	}
	const reasons = readChange(entry, KEYS.reasons);
	if (reasons) {
		const before = readStringArray(reasons.oldValue) ?? [];
		const after = readStringArray(reasons.newValue) ?? [];
		const added = after.filter((reason) => !before.includes(reason));
		const removed = before.filter((reason) => !after.includes(reason));
		for (const reason of added)
			add(`${KEYS.reasons}:${reason}`, 'add', 'audit_cases_reason_added', {text: text(reason)});
		for (const reason of removed) {
			add(`${KEYS.reasons}:${reason}`, 'remove', 'audit_cases_reason_removed', {text: text(reason)});
		}
		const kept = after.filter((reason) => before.includes(reason));
		if (kept.join('\n') !== before.filter((reason) => after.includes(reason)).join('\n')) {
			add(KEYS.reasons, 'neutral', 'audit_cases_reason_order');
		}
	}
	for (const key of SOVERIX_CASE_ACCESS_KEYS) {
		const change = readChange(entry, KEYS[key]);
		if (!change) continue;
		const before = readStringArray(change.oldValue) ?? [];
		const after = readStringArray(change.newValue) ?? [];
		const row = (id: string, tone: AuditLogTone, what: 'added' | 'removed') =>
			add(`${KEYS[key]}:${id}`, tone, `audit_cases_${key}_${what}`, {role: {kind: 'role', id, recordedName: null}});
		for (const id of after) if (!before.includes(id)) row(id, 'add', 'added');
		for (const id of before) if (!after.includes(id)) row(id, 'remove', 'removed');
	}
}

/** For a MEMBER_UPDATE entry: a warning by hand, or a case that was edited or voided. */
export function presentSoverixCase(
	entry: GuildAuditLogEntryResponse,
	{actor, target}: Pick<AuditLogSentence['values'], 'actor' | 'target'>,
): {summary: AuditLogSentence; summaryRows: Array<AuditLogDetailRow>; rows: Array<AuditLogDetailRow>} | null {
	const sentence = (key: AutomationTextKey, values: AuditLogSentence['values'] = {}) => ({
		descriptor: automationDescriptor(key),
		values,
	});
	for (const [name, tone] of [
		['warned', 'add'],
		['voided', 'remove'],
		['edited', 'neutral'],
	] as const) {
		const number = readNumber(readChange(entry, KEYS[name])?.newValue);
		if (number === null) continue;
		// As text: a number would get a separator, 1,234.
		const values = {number: text(String(number))};
		const reason = readChange(entry, KEYS.reason);
		const reasonRow = (value: unknown, id: string, key: AutomationTextKey): Array<AuditLogDetailRow> => {
			const written = readString(value);
			return written ? [{id, tone: 'neutral', sentence: sentence(key, {text: text(written)})}] : [];
		};
		const reasonRows = [
			...reasonRow(reason?.oldValue, `${KEYS.reason}:before`, 'audit_case_reason_before'),
			...reasonRow(reason?.newValue, `${KEYS.reason}:after`, 'audit_case_reason_after'),
		];
		return {
			summary: sentence(`audit_case_${name}`, {actor: actor!, target: target!, ...values}),
			summaryRows: reasonRows,
			rows: [{id: KEYS[name], tone, sentence: sentence(`audit_case_${name}_row`, values)}, ...reasonRows],
		};
	}
	return null;
}
