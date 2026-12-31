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
} from '@app/features/guild/utils/guild_tabs/audit_log/AuditLogValues';
import {type ApplicationTextKey, applicationDescriptor} from '@app/features/soverix_applications/ApplicationMessages';
import {
	SOVERIX_APPLICATION_AUDIT_KEYS as KEYS,
	SOVERIX_APPLICATION_ACTIONS,
	SOVERIX_APPLICATION_LEFTOVERS,
} from '@fluxer/constants/src/SoverixApplicationConstants';
import type {GuildAuditLogEntryResponse} from '@fluxer/schema/src/domains/guild/GuildAuditLogSchemas';

/** Rows for the changes of the applications in a GUILD_UPDATE entry. */
export function presentSoverixApplications(
	entry: GuildAuditLogEntryResponse,
): Array<{row: AuditLogDetailRow; summary: null}> {
	const changes: Array<{row: AuditLogDetailRow; summary: null}> = [];
	const add = (id: string, tone: AuditLogTone, key: ApplicationTextKey, values: AuditLogSentence['values'] = {}) =>
		changes.push({row: {id, tone, sentence: {descriptor: applicationDescriptor(key), values}}, summary: null});
	const enabled = readBoolean(readChange(entry, KEYS.enabled)?.newValue);
	if (enabled !== null) add(KEYS.enabled, enabled ? 'add' : 'remove', enabled ? 'audit_on' : 'audit_off');
	const leftovers = readString(readChange(entry, KEYS.leftovers)?.newValue);
	const choice = SOVERIX_APPLICATION_LEFTOVERS.find((value) => value === leftovers);
	if (choice) add(KEYS.leftovers, 'neutral', `audit_leftovers_${choice}`);
	if (readChange(entry, KEYS.questions)) add(KEYS.questions, 'neutral', 'audit_questions');
	if (readChange(entry, KEYS.reviewers)) add(KEYS.reviewers, 'neutral', 'audit_reviewers');
	const days = readNumber(readChange(entry, KEYS.cooldown)?.newValue);
	if (days !== null) add(KEYS.cooldown, 'neutral', 'audit_cooldown', {days});
	const channel = readChange(entry, KEYS.channel);
	if (channel) {
		const id = readSnowflake(channel.newValue);
		if (id === null) add(KEYS.channel, 'remove', 'audit_channel_none');
		else {
			add(KEYS.channel, 'neutral', 'audit_channel', {
				channel: {kind: 'channel', id, recordedName: null, fallback: 'channel'},
			});
		}
	}
	return changes;
}

/** A decision about an application, in a MEMBER_UPDATE entry. */
export function presentSoverixDecision(
	entry: GuildAuditLogEntryResponse,
	{actor, target}: Pick<AuditLogSentence['values'], 'actor' | 'target'>,
): {summary: AuditLogSentence; summaryRows: Array<AuditLogDetailRow>; rows: Array<AuditLogDetailRow>} | null {
	const decision = readString(readChange(entry, KEYS.decision)?.newValue);
	const action = SOVERIX_APPLICATION_ACTIONS.find((value) => value === decision);
	if (!action) return null;
	return {
		summary: {descriptor: applicationDescriptor(`audit_${action}`), values: {actor: actor!, target: target!}},
		summaryRows: [],
		rows: [
			{
				id: KEYS.decision,
				tone: action === 'accept' ? 'add' : 'remove',
				sentence: {descriptor: applicationDescriptor(`audit_${action}_row`), values: {}},
			},
		],
	};
}
