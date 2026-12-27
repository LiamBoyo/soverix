// SPDX-License-Identifier: AGPL-3.0-or-later

import {type ChannelID, createUserID, type GuildID, type MessageID, type UserID} from '@app/api/BrandedTypes';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import type {GuildAuditLogChange} from '@app/api/guild/GuildAuditLogTypes';
import {Logger} from '@app/api/Logger';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {soverixCaseRepository as caseLog, type SoverixCaseRow} from '@app/api/soverix_automation/SoverixCaseRepository';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import type {SoverixCaseKind, SoverixCaseNotice, SoverixCaseSource} from '@fluxer/constants/src/SoverixCaseConstants';
import type {SoverixCaseQuote} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';

/*
 * Every kick, ban and timeout goes through the audit log of upstream, whoever does it and however. That is where they
 * become cases (GuildAuditLogService.record). A case that cannot be written never stops the moderation: the error only
 * goes to the log of the API.
 */

/** The audit log reasons of our own timeouts. Those cases are written where the rule is known. */
export const SOVERIX_SANCTION_REASONS = [
	'Soverix word filter',
	'Soverix message protection',
	'Soverix warnings',
] as const;
export type SoverixSanctionReason = (typeof SOVERIX_SANCTION_REASONS)[number];

export interface NewSoverixCase {
	guildId: GuildID;
	kind: SoverixCaseKind;
	source: SoverixCaseSource;
	userId: UserID;
	actorId?: UserID | null;
	rule?: string | null;
	channelId?: ChannelID | null;
	text?: string | null;
	amount?: number | null;
	until?: Date | null;
	counts?: boolean;
	warningId?: string | null;
	notice?: SoverixCaseNotice | null;
	messageId?: MessageID | null;
	quote?: SoverixCaseQuote | null;
}

/** Whether the community collects cases right now. */
export async function isSoverixCaseLogOn(guildId: GuildID): Promise<boolean> {
	return (
		(await caseLog.getGuild(guildId))?.enabled === true &&
		(await caseLog.isSwitchedOn()) &&
		(await automation.isEnabled())
	);
}

export async function createSoverixCase(input: NewSoverixCase): Promise<SoverixCaseRow> {
	return await caseLog.create({
		guild_id: input.guildId,
		kind: input.kind,
		source: input.source,
		user_id: input.userId,
		actor_id: input.actorId ?? null,
		rule: input.rule ?? null,
		channel_id: input.channelId ?? null,
		text: input.text ?? null,
		amount: input.amount ?? null,
		until: input.until ?? null,
		counts: input.counts ?? false,
		warning_id: input.warningId ?? null,
		notice: input.notice ?? null,
		message_id: input.messageId ?? null,
		quote: input.quote ? JSON.stringify(input.quote) : null,
		created_at: new Date(),
		edited_by: null,
		edited_at: null,
		voided_by: null,
		voided_at: null,
	});
}

/** Never throws. Null when the case log is off, or when the case could not be written. */
export async function recordSoverixCase(input: NewSoverixCase): Promise<SoverixCaseRow | null> {
	try {
		return (await isSoverixCaseLogOn(input.guildId)) ? await createSoverixCase(input) : null;
	} catch (error) {
		Logger.error(
			{error, guildId: input.guildId.toString(), userId: input.userId.toString(), kind: input.kind},
			'Could not write a case, the moderation itself is done',
		);
		return null;
	}
}

interface AuditRecord {
	guildId: GuildID;
	userId: UserID;
	action: AuditLogActionType;
	targetId?: bigint | string | null;
	auditLogReason?: string | null;
	changes?: GuildAuditLogChange | null;
}

const KINDS: Partial<Record<AuditLogActionType, SoverixCaseKind>> = {
	[AuditLogActionType.MEMBER_KICK]: 'kick',
	[AuditLogActionType.MEMBER_BAN_ADD]: 'ban',
	[AuditLogActionType.MEMBER_BAN_REMOVE]: 'unban',
};

function dateOf(value: unknown): Date | null {
	const date = typeof value === 'string' ? new Date(value) : null;
	return date && !Number.isNaN(date.getTime()) ? date : null;
}

/** What the entry means for the case log. Null: nothing. */
function readRecord({action, changes, auditLogReason, userId}: AuditRecord) {
	const newValueOf = (key: string) => changes?.find((change) => change.key === key)?.new_value;
	const kind = KINDS[action];
	if (kind) return {kind, until: kind === 'ban' ? dateOf(newValueOf('expires_at')) : null};
	if (action !== AuditLogActionType.MEMBER_UPDATE) return null;
	const timeout = changes?.find((change) => change.key === 'communication_disabled_until');
	if (!timeout) return null;
	if (userId === SYSTEM_USER_ID && SOVERIX_SANCTION_REASONS.some((reason) => reason === auditLogReason)) return null;
	const until = dateOf(timeout.new_value);
	if (until && until.getTime() > Date.now()) return {kind: 'timeout' as const, until};
	// Clearing one that had ended already is no moderation.
	const before = dateOf(timeout.old_value);
	return before && before.getTime() > Date.now() ? {kind: 'timeout_end' as const, until: null} : null;
}

/** Never throws. */
export async function onSoverixAuditLogRecorded(record: AuditRecord): Promise<void> {
	try {
		const meaning = readRecord(record);
		if (!meaning || record.targetId == null) return;
		const bySystem = record.userId === SYSTEM_USER_ID;
		await recordSoverixCase({
			...meaning,
			guildId: record.guildId,
			source: bySystem ? 'system' : 'moderator',
			userId: createUserID(BigInt(record.targetId)),
			actorId: bySystem ? null : record.userId,
			text: record.auditLogReason?.trim() || null,
		});
	} catch (error) {
		Logger.error({error, guildId: record.guildId.toString()}, 'Could not read an audit log entry for the case log');
	}
}
