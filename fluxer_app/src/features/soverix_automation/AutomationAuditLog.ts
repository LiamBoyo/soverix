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
import {addCaseRows, presentSoverixCase} from '@app/features/soverix_automation/CaseAuditLog';
import {addProtectionRows} from '@app/features/soverix_automation/ProtectionAuditLog';
import {durationText} from '@app/features/soverix_automation/WordFilterDuration';
import {
	SOVERIX_AUTOMATION_MODULES,
	SOVERIX_AUTOMATION_QUEUE_AUDIT_KEY,
	soverixAutomationAuditKey,
} from '@fluxer/constants/src/SoverixAutomationConstants';
import {SOVERIX_AUTO_ROLE_AUDIT_KEYS as ROLES} from '@fluxer/constants/src/SoverixAutoRoleConstants';
import {
	SOVERIX_WORD_FILTER_ACTIONS,
	SOVERIX_WORD_FILTER_AUDIT_KEYS as WORDS,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {GuildAuditLogEntryResponse} from '@fluxer/schema/src/domains/guild/GuildAuditLogSchemas';

interface AutomationChange {
	row: AuditLogDetailRow;
	summary: null;
}

export type AddRow = (
	id: string,
	tone: AuditLogTone,
	key: AutomationTextKey,
	values?: AuditLogSentence['values'],
) => void;

/** The API writes `k***a (prefix, log)` or `k***a (word, timeout 60)`. */
const localizeWords = (words: string) =>
	words.replace(
		/\((word|prefix|contains)(?:, (block|warn|timeout|log)(?: (\d+))?)?\)/gu,
		(_match, mode, action, minutes) => {
			const names = [`wordsMode_${mode}`, ...(action ? [`wordsAction_${action}`] : [])];
			const parts = names.map((name) => automationText(name as AutomationTextKey).toLowerCase());
			if (minutes) parts.push(durationText(Number(minutes)));
			return `(${parts.join(', ')})`;
		},
	);

function addAutoRoleRows(entry: GuildAuditLogEntryResponse, add: AddRow): void {
	const role = (id: string) => ({kind: 'role' as const, id, recordedName: null});
	const enabled = readBoolean(readChange(entry, ROLES.enabled)?.newValue);
	if (enabled !== null) add(ROLES.enabled, enabled ? 'add' : 'remove', enabled ? 'audit_roles_on' : 'audit_roles_off');
	const ids = readStringArray(readChange(entry, ROLES.role_ids)?.newValue);
	if (ids?.length === 0) add(ROLES.role_ids, 'remove', 'audit_roles_none');
	for (const id of ids ?? []) add(`${ROLES.role_ids}:${id}`, 'neutral', 'audit_roles_role', {role: role(id)});
	const delay = readNumber(readChange(entry, ROLES.delay_minutes)?.newValue);
	if (delay === 0) add(ROLES.delay_minutes, 'remove', 'audit_roles_delay_none');
	else if (delay !== null) {
		add(ROLES.delay_minutes, 'neutral', 'audit_roles_delay', {length: {kind: 'text', value: durationText(delay)}});
	}
	const rules = readBoolean(readChange(entry, ROLES.accept_rules)?.newValue);
	if (rules !== null) {
		add(ROLES.accept_rules, rules ? 'add' : 'remove', rules ? 'audit_roles_rules_on' : 'audit_roles_rules_off');
	}
	const accept = readChange(entry, ROLES.accept_role_id);
	if (accept) {
		const id = readSnowflake(accept.newValue);
		if (id === null) add(ROLES.accept_role_id, 'remove', 'audit_roles_accept_none');
		else add(ROLES.accept_role_id, 'neutral', 'audit_roles_accept', {role: role(id)});
	}
}

function addWordFilterRows(entry: GuildAuditLogEntryResponse, add: AddRow): void {
	const newValueOf = (key: string) => readChange(entry, key)?.newValue;
	const addSwitch = (key: string, name: string) => {
		const on = readBoolean(newValueOf(key));
		if (on !== null) add(key, on ? 'add' : 'remove', `audit_words_${name}${on ? 'on' : 'off'}` as AutomationTextKey);
	};
	addSwitch(WORDS.enabled, '');
	addSwitch(WORDS.accents, 'accents_');
	addSwitch(WORDS.log_full_words, 'full_');
	addSwitch(WORDS.exempt_moderators, 'moderators_');
	addSwitch(WORDS.check_nicknames, 'nicknames_');
	addSwitch(WORDS.check_thread_names, 'threads_');
	addSwitch(WORDS.check_webhooks, 'webhooks_');
	const action = newValueOf(WORDS.action);
	const known = SOVERIX_WORD_FILTER_ACTIONS.find((name) => name === action);
	if (known) add(WORDS.action, 'neutral', `audit_words_action_${known}`);
	const text = (value: string) => ({kind: 'text' as const, value});
	const length = readNumber(newValueOf(WORDS.timeout_minutes));
	if (length !== null)
		add(WORDS.timeout_minutes, 'neutral', 'audit_words_timeout', {length: text(durationText(length))});
	const escalation = /^(on|off) (\d+)\/(\d+)\/(\d+)$/u.exec(readString(newValueOf(WORDS.escalation)) ?? '');
	if (escalation?.[1] === 'off') add(WORDS.escalation, 'remove', 'audit_words_escalation_off');
	else if (escalation) {
		add(WORDS.escalation, 'add', 'audit_words_escalation_on', {
			warnings: Number(escalation[2]),
			window: text(durationText(Number(escalation[3]) * 60)),
			length: text(durationText(Number(escalation[4]))),
		});
	}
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

/** For a MEMBER_UPDATE entry: a moderator reset the warnings of the member, or did something with a case. */
export function presentSoverixWarningsReset(
	entry: GuildAuditLogEntryResponse,
	{actor, target}: Pick<AuditLogSentence['values'], 'actor' | 'target'>,
): {summary: AuditLogSentence; summaryRows: Array<AuditLogDetailRow>; rows: Array<AuditLogDetailRow>} | null {
	const count = readNumber(readChange(entry, WORDS.warnings)?.oldValue);
	if (count === null) return presentSoverixCase(entry, {actor, target});
	const sentence = (key: AutomationTextKey, values: AuditLogSentence['values']) => ({
		descriptor: automationDescriptor(key),
		values,
	});
	return {
		summary: sentence('audit_words_warnings_reset', {actor: actor!, target: target!, count}),
		summaryRows: [],
		rows: [{id: WORDS.warnings, tone: 'remove', sentence: sentence('audit_words_warnings_reset_row', {count})}],
	};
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
	addAutoRoleRows(entry, add);
	addWordFilterRows(entry, add);
	addProtectionRows(entry, add);
	addCaseRows(entry, add);
	return changes;
}
