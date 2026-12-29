// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
	AuditLogDetailRow,
	AuditLogSentence,
	AuditLogTone,
} from '@app/features/guild/utils/guild_tabs/audit_log/AuditLogPresentationTypes';
import {
	readBoolean,
	readChange,
	readSnowflake,
	readString,
} from '@app/features/guild/utils/guild_tabs/audit_log/AuditLogValues';
import {
	type ServerHomeTextKey,
	serverHomeDescriptor,
	serverHomeText,
} from '@app/features/soverix_server_home/ServerHomeMessages';
import {
	isSoverixHomeBlockType,
	SOVERIX_HOME_AUDIT_KEYS as KEYS,
} from '@fluxer/constants/src/SoverixServerHomeConstants';
import type {GuildAuditLogEntryResponse} from '@fluxer/schema/src/domains/guild/GuildAuditLogSchemas';

/** Rows for the home page changes of a GUILD_UPDATE entry. */
export function presentSoverixServerHome(
	entry: GuildAuditLogEntryResponse,
): Array<{row: AuditLogDetailRow; summary: null}> {
	const changes: Array<{row: AuditLogDetailRow; summary: null}> = [];
	const add = (id: string, tone: AuditLogTone, key: ServerHomeTextKey, values: AuditLogSentence['values'] = {}) =>
		changes.push({row: {id, tone, sentence: {descriptor: serverHomeDescriptor(key), values}}, summary: null});
	const enabled = readBoolean(readChange(entry, KEYS.enabled)?.newValue);
	if (enabled !== null) add(KEYS.enabled, enabled ? 'add' : 'remove', enabled ? 'audit_on' : 'audit_off');
	const join = readBoolean(readChange(entry, KEYS.open_on_join)?.newValue);
	if (join !== null) add(KEYS.open_on_join, join ? 'add' : 'remove', join ? 'audit_join_on' : 'audit_join_off');
	const role = readChange(entry, KEYS.base_role_id);
	if (role) {
		const id = readSnowflake(role.newValue);
		if (id === null) add(KEYS.base_role_id, 'neutral', 'audit_role_everyone');
		else add(KEYS.base_role_id, 'neutral', 'audit_role', {role: {kind: 'role', id, recordedName: null}});
	}
	const blocks = readChange(entry, KEYS.blocks);
	if (blocks) {
		const names = (readString(blocks.newValue) ?? '')
			.split(', ')
			.filter(isSoverixHomeBlockType)
			.map((type) => serverHomeText(`block_${type}`));
		if (names.length === 0) add(KEYS.blocks, 'remove', 'audit_blocks_none');
		else add(KEYS.blocks, 'neutral', 'audit_blocks', {blocks: {kind: 'text', value: names.join(', ')}});
	}
	if (readChange(entry, KEYS.notice)) add(KEYS.notice, 'neutral', 'audit_notice');
	if (readChange(entry, KEYS.links)) add(KEYS.links, 'neutral', 'audit_links');
	if (readChange(entry, KEYS.team)) add(KEYS.team, 'neutral', 'audit_team');
	if (readChange(entry, KEYS.contact)) add(KEYS.contact, 'neutral', 'audit_contact');
	const cover = readChange(entry, KEYS.cover);
	if (cover) {
		const uploaded = readString(cover.newValue) !== null;
		add(KEYS.cover, uploaded ? 'add' : 'remove', uploaded ? 'audit_cover' : 'audit_cover_removed');
	}
	return changes;
}
