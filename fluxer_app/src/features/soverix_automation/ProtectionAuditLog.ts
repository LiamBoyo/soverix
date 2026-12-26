// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	readBoolean,
	readChange,
	readNumber,
	readSnowflake,
	readString,
	readStringArray,
} from '@app/features/guild/utils/guild_tabs/audit_log/AuditLogValues';
import type {AddRow} from '@app/features/soverix_automation/AutomationAuditLog';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {durationText} from '@app/features/soverix_automation/WordFilterDuration';
import {
	SOVERIX_PROTECTION_AUDIT_KEYS as KEYS,
	SOVERIX_PROTECTION_PAGE_MODES,
	SOVERIX_PROTECTION_RULES,
} from '@fluxer/constants/src/SoverixProtectionConstants';
import {SOVERIX_WORD_FILTER_ACTIONS} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {GuildAuditLogEntryResponse} from '@fluxer/schema/src/domains/guild/GuildAuditLogSchemas';

/** The changes of the message protection in a GUILD_UPDATE entry. */
export function addProtectionRows(entry: GuildAuditLogEntryResponse, add: AddRow): void {
	const newValueOf = (key: string) => readChange(entry, key)?.newValue;
	const text = (value: string) => ({kind: 'text' as const, value});
	const enabled = readBoolean(newValueOf(KEYS.enabled));
	if (enabled !== null) {
		add(KEYS.enabled, enabled ? 'add' : 'remove', enabled ? 'audit_protection_on' : 'audit_protection_off');
	}
	const moderators = readBoolean(newValueOf(KEYS.exempt_moderators));
	if (moderators !== null) {
		const key = moderators ? 'audit_protection_moderators_on' : 'audit_protection_moderators_off';
		add(KEYS.exempt_moderators, moderators ? 'add' : 'remove', key);
	}
	for (const rule of SOVERIX_PROTECTION_RULES) {
		// `on warn 7/5`, `on block allowlist`.
		const [state, actionName, details = ''] = (readString(newValueOf(KEYS[rule])) ?? '').split(' ');
		const name = text(automationText(`protectionRule_${rule}`));
		if (state === 'off') add(KEYS[rule], 'remove', 'audit_protection_rule_off', {rule: name});
		const action = SOVERIX_WORD_FILTER_ACTIONS.find((known) => known === actionName);
		if (state !== 'on' || !action) continue;
		const mode = SOVERIX_PROTECTION_PAGE_MODES.find((known) => known === details);
		const shown = [automationText(`wordsAction_${action}`)];
		if (mode) shown.push(automationText(`protectionMode_${mode}`));
		else if (details) shown.push(details);
		add(KEYS[rule], 'add', 'audit_protection_rule_on', {rule: name, details: text(shown.join(', '))});
	}
	const length = readNumber(newValueOf(KEYS.timeout_minutes));
	if (length !== null) {
		add(KEYS.timeout_minutes, 'neutral', 'audit_protection_timeout', {length: text(durationText(length))});
	}
	if (readChange(entry, KEYS.log_channel_id)) {
		const id = readSnowflake(newValueOf(KEYS.log_channel_id));
		if (id === null) add(KEYS.log_channel_id, 'remove', 'audit_protection_log_none');
		else {
			add(KEYS.log_channel_id, 'neutral', 'audit_protection_log_channel', {
				channel: {kind: 'channel', id, recordedName: null, fallback: 'channel'},
			});
		}
	}
	for (const [key, row] of [
		[KEYS.exempt_role_ids, 'audit_protection_roles'],
		[KEYS.exempt_channel_ids, 'audit_protection_channels'],
	] as const) {
		const ids = readStringArray(newValueOf(key));
		if (ids) add(key, 'neutral', row, {count: ids.length});
	}
	for (const list of ['blocked', 'allowed', 'partners'] as const) {
		const entries = readString(newValueOf(KEYS[list]));
		if (entries) add(KEYS[list], 'neutral', `audit_protection_${list}`, {entries: text(entries)});
	}
}
