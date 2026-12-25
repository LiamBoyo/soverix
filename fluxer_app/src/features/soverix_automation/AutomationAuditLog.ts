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
} from '@app/features/guild/utils/guild_tabs/audit_log/AuditLogValues';
import {type AutomationTextKey, automationDescriptor} from '@app/features/soverix_automation/AutomationMessages';
import {
	SOVERIX_AUTOMATION_MODULES,
	SOVERIX_AUTOMATION_QUEUE_AUDIT_KEY,
	soverixAutomationAuditKey,
} from '@fluxer/constants/src/SoverixAutomationConstants';
import type {GuildAuditLogEntryResponse} from '@fluxer/schema/src/domains/guild/GuildAuditLogSchemas';

interface AutomationChange {
	row: AuditLogDetailRow;
	summary: null;
}

/** Rows for the automation changes of a GUILD_UPDATE entry. */
export function presentSoverixAutomation(entry: GuildAuditLogEntryResponse): Array<AutomationChange> {
	const changes: Array<AutomationChange> = [];
	const add = (id: string, tone: AuditLogTone, key: AutomationTextKey, values: AuditLogSentence['values'] = {}) =>
		changes.push({row: {id, tone, sentence: {descriptor: automationDescriptor(key), values}}, summary: null});
	for (const module of SOVERIX_AUTOMATION_MODULES) {
		const enabledKey = soverixAutomationAuditKey(module, 'enabled');
		const enabled = readBoolean(readChange(entry, enabledKey)?.newValue);
		if (enabled !== null) {
			add(enabledKey, enabled ? 'add' : 'remove', enabled ? `audit_${module}_on` : `audit_${module}_off`);
		}
		const channelKey = soverixAutomationAuditKey(module, 'channel_id');
		const channelId = readSnowflake(readChange(entry, channelKey)?.newValue);
		if (channelId !== null) {
			add(channelKey, 'neutral', `audit_${module}_channel`, {
				channel: {kind: 'channel', id: channelId, recordedName: null, fallback: 'channel'},
			});
		}
		const textKey = soverixAutomationAuditKey(module, 'text');
		if (readChange(entry, textKey) !== null) add(textKey, 'neutral', `audit_${module}_text`);
		const testKey = soverixAutomationAuditKey(module, 'test');
		if (readChange(entry, testKey) !== null) add(testKey, 'neutral', `audit_${module}_test`);
	}
	const limit = readNumber(readChange(entry, SOVERIX_AUTOMATION_QUEUE_AUDIT_KEY)?.newValue);
	if (limit !== null) add(SOVERIX_AUTOMATION_QUEUE_AUDIT_KEY, 'neutral', 'audit_queue', {limit});
	return changes;
}
