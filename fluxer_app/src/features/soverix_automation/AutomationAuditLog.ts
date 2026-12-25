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
import {
	type AutomationTextKey,
	automationDescriptor,
	automationText,
} from '@app/features/soverix_automation/AutomationMessages';
import {
	SOVERIX_AUTOMATION_MODULES,
	SOVERIX_AUTOMATION_QUEUE_AUDIT_KEY,
	soverixAutomationAuditKey,
} from '@fluxer/constants/src/SoverixAutomationConstants';
import {SOVERIX_WORD_FILTER_AUDIT_KEYS as WORDS} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {GuildAuditLogEntryResponse} from '@fluxer/schema/src/domains/guild/GuildAuditLogSchemas';

interface AutomationChange {
	row: AuditLogDetailRow;
	summary: null;
}

type AddRow = (id: string, tone: AuditLogTone, key: AutomationTextKey, values?: AuditLogSentence['values']) => void;

/** The API writes `k***a (prefix, log)`. */
const localizeWords = (words: string) =>
	words.replace(/\((word|prefix|contains)(?:, (block|log))?\)/gu, (_match, mode: string, action?: string) => {
		const names = [`wordsMode_${mode}`, ...(action ? [`wordsAction_${action}`] : [])];
		return `(${names.map((name) => automationText(name as AutomationTextKey).toLowerCase()).join(', ')})`;
	});

function addWordFilterRows(entry: GuildAuditLogEntryResponse, add: AddRow): void {
	const newValueOf = (key: string) => readChange(entry, key)?.newValue;
	const addSwitch = (key: string, name: string) => {
		const on = readBoolean(newValueOf(key));
		if (on !== null) add(key, on ? 'add' : 'remove', `audit_words_${name}${on ? 'on' : 'off'}` as AutomationTextKey);
	};
	addSwitch(WORDS.enabled, '');
	addSwitch(WORDS.accents, 'accents_');
	addSwitch(WORDS.exempt_moderators, 'moderators_');
	const action = newValueOf(WORDS.action);
	if (action === 'block' || action === 'log') add(WORDS.action, 'neutral', `audit_words_action_${action}`);
	if (readChange(entry, WORDS.log_channel_id)) {
		const id = readSnowflake(newValueOf(WORDS.log_channel_id));
		if (id === null) add(WORDS.log_channel_id, 'remove', 'audit_words_log_none');
		else {
			add(WORDS.log_channel_id, 'neutral', 'audit_words_log_channel', {
				channel: {kind: 'channel', id, recordedName: null, fallback: 'channel'},
			});
		}
	}
	for (const [key, text] of [
		[WORDS.exempt_role_ids, 'audit_words_roles'],
		[WORDS.exempt_channel_ids, 'audit_words_channels'],
	] as const) {
		const ids = readStringArray(newValueOf(key));
		if (ids) add(key, 'neutral', text, {count: ids.length});
	}
	for (const [key, tone, text] of [
		[WORDS.added, 'add', 'audit_words_added'],
		[WORDS.changed, 'neutral', 'audit_words_changed'],
		[WORDS.removed, 'remove', 'audit_words_removed'],
	] as const) {
		const words = readString(newValueOf(key));
		if (words) add(key, tone, text, {words: {kind: 'text', value: localizeWords(words)}});
	}
	if (readChange(entry, WORDS.allowed)) add(WORDS.allowed, 'neutral', 'audit_words_allowed');
}

/** Rows for the automation changes of a GUILD_UPDATE entry. */
export function presentSoverixAutomation(entry: GuildAuditLogEntryResponse): Array<AutomationChange> {
	const changes: Array<AutomationChange> = [];
	const add: AddRow = (id, tone, key, values = {}) =>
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
	addWordFilterRows(entry, add);
	return changes;
}
