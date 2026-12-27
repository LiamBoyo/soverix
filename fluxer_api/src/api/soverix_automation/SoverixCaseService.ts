// SPDX-License-Identifier: AGPL-3.0-or-later

import {randomUUID} from 'node:crypto';
import {type ChannelID, createUserID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import type {ChannelService} from '@app/api/channel/services/ChannelService';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import {Logger} from '@app/api/Logger';
import {getGuildAuditLogService, getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import type {User} from '@app/api/models/User';
import {findSoverixGuildChannel} from '@app/api/soverix_automation/SoverixAutomationChannels';
import {assertSoverixAutomationEnabled} from '@app/api/soverix_automation/SoverixAutomationService';
import {
	assertBelowInSoverixCases,
	isBelowInSoverixCases,
	isSoverixGuildOwner,
	type SoverixCaseAccess,
	type SoverixGuildAuth,
} from '@app/api/soverix_automation/SoverixCaseAccess';
import {
	caseMessageUnavailableError,
	caseNotEditableError,
	caseNotVoidableError,
	casesDisabledError,
	casesNotEnabledError,
	caseTargetInvalidError,
	caseUnknownError,
} from '@app/api/soverix_automation/SoverixCaseErrors';
import {createSoverixCase, isSoverixCaseLogOn, recordSoverixCase} from '@app/api/soverix_automation/SoverixCaseHooks';
import {queueSoverixCaseNotice} from '@app/api/soverix_automation/SoverixCaseNotice';
import {
	canReadSoverixSource,
	describeSoverixQuote,
	previewSoverixCaseSource,
	type SoverixCaseSource,
	takeSoverixCaseSource,
} from '@app/api/soverix_automation/SoverixCaseQuote';
import {
	soverixCaseRepository as caseLog,
	type SoverixCaseRow,
	soverixCaseQuote,
	soverixCaseSettings,
} from '@app/api/soverix_automation/SoverixCaseRepository';
import {soverixCaseCutoff} from '@app/api/soverix_automation/SoverixCaseRetention';
import {assertSoverixCaseText} from '@app/api/soverix_automation/SoverixCaseText';
import {describeSoverixMessageUrl} from '@app/api/soverix_automation/SoverixWordFilterLog';
import {
	countSoverixManualWarning,
	wouldTimeOutSoverixMember,
} from '@app/api/soverix_automation/SoverixWordFilterSanctions';
import {getSoverixWordFilter} from '@app/api/soverix_automation/SoverixWordFilterService';
import {getSoverixMemberWarnings, removeSoverixWarning} from '@app/api/soverix_automation/SoverixWordFilterWarnings';
import {systemDmsHidden} from '@app/api/user/services/SystemDmMessage';
import {mapUserToPartialResponse} from '@app/api/user/UserMappers';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {escapeSoverixAutomationName} from '@fluxer/constants/src/SoverixAutomationConstants';
import {
	SOVERIX_CASE_AUDIT_KEYS as AUDIT_KEYS,
	SOVERIX_CASE_PAGE_SIZE as PAGE_SIZE,
	SOVERIX_CASE_VOIDABLE_KINDS,
} from '@fluxer/constants/src/SoverixCaseConstants';
import {splitSoverixMinutes} from '@fluxer/constants/src/SoverixWordFilterConstants';
import {DELETED_USER_ID} from '@fluxer/constants/src/UserConstants';
import {UnknownGuildMemberError} from '@fluxer/errors/src/domains/guild/UnknownGuildMemberError';
import type {
	SoverixCase,
	SoverixCaseListQuery,
	SoverixCaseMessageRef,
	SoverixCasePage,
	SoverixCasePerson,
	SoverixCaseSummary,
	SoverixCaseVoidResponse,
	SoverixCaseWarnPreview,
	SoverixCaseWarnRequest,
	SoverixCaseWarnResponse,
} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
import type {SoverixWordFilterOutcome} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';

/* What moderators do with cases. The controller checks the access before it calls anything here. */

/** Who reads or writes, in which community. */
export interface SoverixCaseReader {
	auth: SoverixGuildAuth;
	guildId: GuildID;
	userId: UserID;
	access: SoverixCaseAccess;
	channels: ChannelService;
}

const SCAN_BATCH = 100;
/** With a filter that matches little, a page ends after this many batches. The next one goes on. */
const SCAN_BATCHES = 5;

/** The switches of the instance. What a community wrote stays readable when it turns its own switch off. */
export async function assertSoverixCasesEnabled(): Promise<void> {
	await assertSoverixAutomationEnabled();
	if (!(await caseLog.isSwitchedOn())) throw casesDisabledError();
}

async function assertCollecting(guildId: GuildID): Promise<void> {
	if (!(await isSoverixCaseLogOn(guildId))) throw casesNotEnabledError();
}

async function cutoffOf(guildId: GuildID): Promise<Date> {
	return soverixCaseCutoff(soverixCaseSettings(await caseLog.getGuild(guildId)).retention_days);
}

/** Whether the reader may read quotes from this channel. Of one that is gone, those who could see every channel. */
async function canReadQuotes({auth, guildId, userId, channels}: SoverixCaseReader, id: ChannelID): Promise<boolean> {
	if (await findSoverixGuildChannel(guildId, id)) return await canReadSoverixSource(channels, userId, id);
	return isSoverixGuildOwner(auth, userId) || ((await auth.getMyPermissions()) & Permissions.ADMINISTRATOR) !== 0n;
}

export async function mapSoverixCases(
	reader: SoverixCaseReader,
	rows: ReadonlyArray<SoverixCaseRow>,
): Promise<Array<SoverixCase>> {
	const {auth, guildId, userId, access} = reader;
	const deletedId = createUserID(DELETED_USER_ID);
	const people = rows.flatMap((row) => [row.user_id, row.actor_id, row.edited_by, row.voided_by]);
	const ids = [...new Set(people)].filter((id): id is UserID => id !== null && id !== deletedId);
	const users = new Map(
		(ids.length > 0 ? await getUserRepository().listUsers(ids) : []).map((user) => [user.id, user]),
	);
	const person = (id: UserID): SoverixCasePerson => {
		const user = users.get(id);
		return {user_id: id.toString(), user: user ? mapUserToPartialResponse(user) : null};
	};
	const targets = [...new Set(rows.map((row) => row.user_id))];
	const below = new Map(
		await Promise.all(targets.map(async (id) => [id, await isBelowInSoverixCases(auth, guildId, userId, id)] as const)),
	);
	const sources = new Set(rows.flatMap((row) => (soverixCaseQuote(row) && row.channel_id ? [row.channel_id] : [])));
	const readable = new Map(
		await Promise.all([...sources].map(async (id) => [id, await canReadQuotes(reader, id)] as const)),
	);
	const managesGuild =
		((await auth.getMyPermissions()) & (Permissions.MANAGE_GUILD | Permissions.ADMINISTRATOR)) !== 0n;
	return rows.map((row) => {
		const open =
			row.voided_at === null && SOVERIX_CASE_VOIDABLE_KINDS.includes(row.kind) && below.get(row.user_id) === true;
		const quote = soverixCaseQuote(row);
		const hidden = quote !== null && !(row.channel_id && readable.get(row.channel_id));
		return {
			number: row.case_number,
			kind: row.kind,
			source: row.source,
			member: person(row.user_id),
			actor: row.actor_id === null ? null : person(row.actor_id),
			rule: row.rule,
			channel_id: row.channel_id?.toString() ?? null,
			message_id: hidden ? null : (row.message_id?.toString() ?? null),
			quote: hidden ? null : quote,
			quote_hidden: hidden,
			text: row.text,
			amount: row.amount,
			until: row.until?.toISOString() ?? null,
			counts: row.counts,
			notice: row.notice ?? null,
			created_at: row.created_at.toISOString(),
			edited:
				row.edited_by !== null && row.edited_at ? {by: person(row.edited_by), at: row.edited_at.toISOString()} : null,
			voided:
				row.voided_by !== null && row.voided_at ? {by: person(row.voided_by), at: row.voided_at.toISOString()} : null,
			editable: open && access.view && (row.actor_id === userId || managesGuild),
			voidable: open && access.manage,
		};
	});
}

async function mapOne(reader: SoverixCaseReader, row: SoverixCaseRow): Promise<SoverixCase> {
	return (await mapSoverixCases(reader, [row]))[0]!;
}

/** The newest first. The numbers grow with the time, so the scan ends at the first case that is too old. */
export async function listSoverixCases(
	reader: SoverixCaseReader,
	{before, user_id, actor_id, kind, from, to}: SoverixCaseListQuery,
): Promise<SoverixCasePage> {
	const {guildId} = reader;
	const cutoff = await cutoffOf(guildId);
	const oldest = from && from > cutoff ? from : cutoff;
	const memberId = user_id === undefined ? null : createUserID(user_id);
	const actorId = actor_id === undefined ? null : createUserID(actor_id);
	const readBatch = async (cursor: number) => {
		if (memberId !== null) return await caseLog.listNewestOf(guildId, memberId, 'member', cursor, SCAN_BATCH);
		if (actorId !== null) return await caseLog.listNewestOf(guildId, actorId, 'actor', cursor, SCAN_BATCH);
		return await caseLog.listNewest(guildId, cursor, SCAN_BATCH);
	};
	const found: Array<SoverixCaseRow> = [];
	let cursor = before ?? Number.MAX_SAFE_INTEGER;
	let next: number | null = null;
	scan: for (let batch = 0; batch < SCAN_BATCHES; batch++) {
		const rows = await readBatch(cursor);
		for (const row of rows) {
			if (row.created_at < oldest) {
				next = null;
				break scan;
			}
			if (found.length === PAGE_SIZE) {
				next = cursor;
				break scan;
			}
			cursor = row.case_number;
			if ((kind && row.kind !== kind) || (to && row.created_at >= to)) continue;
			// The rows of a person only point to the cases.
			const full = 'source' in row ? row : await caseLog.get(guildId, row.case_number);
			if (full && (actorId === null || full.actor_id === actorId)) found.push(full);
		}
		next = rows.length < SCAN_BATCH ? null : cursor;
		if (next === null) break;
	}
	return {cases: await mapSoverixCases(reader, found), next};
}

/** How many valid cases a member has, by kind. */
export async function summarizeSoverixCases(guildId: GuildID, userId: UserID): Promise<SoverixCaseSummary> {
	const cutoff = await cutoffOf(guildId);
	const summary: SoverixCaseSummary = {counts: {}, voided: 0};
	for (let cursor = Number.MAX_SAFE_INTEGER; ; ) {
		const rows = await caseLog.listNewestOf(guildId, userId, 'member', cursor, SCAN_BATCH);
		for (const {kind, voided, created_at} of rows) {
			if (created_at < cutoff) return summary;
			if (voided) summary.voided += 1;
			else summary.counts[kind] = (summary.counts[kind] ?? 0) + 1;
		}
		if (rows.length < SCAN_BATCH) return summary;
		cursor = rows.at(-1)!.case_number;
	}
}

async function findTarget({auth, guildId, userId}: SoverixCaseReader, targetId: UserID): Promise<User> {
	if (targetId === SYSTEM_USER_ID || targetId === createUserID(DELETED_USER_ID)) throw caseTargetInvalidError();
	const user = await getUserRepository().findUnique(targetId);
	if (!user) throw new UnknownGuildMemberError();
	await assertBelowInSoverixCases(auth, guildId, userId, targetId);
	return user;
}

const DM_TEXTS = {
	en: {
		title: (guild: string) => `You got a warning in the community **${guild}**.`,
		reason: 'Reason',
		message: 'Your message',
		quote: 'Quote',
		timeout: 'Because of your warnings you are timed out there. Length',
		minute: 'min',
		hour: 'h',
		day: 'd',
	},
	hu: {
		title: (guild: string) => `Figyelmeztetést kaptál a(z) **${guild}** közösségben.`,
		reason: 'Indok',
		message: 'Az üzeneted',
		quote: 'Idézet',
		timeout: 'A figyelmeztetéseid miatt ott ideiglenes korlátozást is kaptál. Hossza',
		minute: 'perc',
		hour: 'óra',
		day: 'nap',
	},
} as const;

/** What the member reads. Never who gave the warning. Null: nobody can get a message of Soverix here. */
async function writeNotice(
	guildId: GuildID,
	target: User,
	reason: string,
	outcome: SoverixWordFilterOutcome | null,
	source: SoverixCaseSource | null,
): Promise<string | null> {
	if (await systemDmsHidden()) return null;
	const guild = await getGuildRepository().findUnique(guildId);
	const language = target.locale?.startsWith('hu') ? 'hu' : 'en';
	const texts = DM_TEXTS[language];
	const lines = [
		texts.title(escapeSoverixAutomationName(guild?.name ?? guildId.toString())),
		`${texts.reason}: ${escapeSoverixAutomationName(reason)}`,
	];
	if (source) {
		lines.push(`${texts.message}: ${describeSoverixMessageUrl(guildId, source.channelId, source.messageId)}`);
		if (source.quote) {
			lines.push(`${texts.quote}: ${escapeSoverixAutomationName(describeSoverixQuote(source.quote, language))}`);
		}
	}
	if (outcome?.timeout === 'applied' && outcome.timeout_minutes) {
		const {count, unit} = splitSoverixMinutes(outcome.timeout_minutes);
		lines.push(`${texts.timeout}: ${count} ${texts[unit]}.`);
	}
	return lines.join('\n');
}

/** The worker tells the member, then writes the log. Never throws: the warning is given already. */
async function announceWarning(
	{guildId, userId}: SoverixCaseReader,
	target: User,
	{reason, counts, notify}: SoverixCaseWarnRequest,
	row: SoverixCaseRow | null,
	outcome: SoverixWordFilterOutcome | null,
	source: SoverixCaseSource | null,
): Promise<{row: SoverixCaseRow | null; notified: boolean}> {
	let message: string | null = null;
	let queued = false;
	try {
		if (notify) message = await writeNotice(guildId, target, reason, outcome, source);
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Could not write the message about a warning');
	}
	const expected = message === null ? 'failed' : 'pending';
	const notice = notify ? expected : 'off';
	try {
		await queueSoverixCaseNotice({
			event: 'warned',
			guild_id: guildId.toString(),
			user_id: target.id.toString(),
			actor_id: userId.toString(),
			case_number: row?.case_number ?? null,
			reason,
			counts,
			outcome,
			message,
			notice,
		});
		queued = true;
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Could not queue the message about a warning');
	}
	const notified = queued && message !== null;
	if (!row || !notify || notified) return {row, notified};
	const failed: SoverixCaseRow = {...row, notice: 'failed'};
	try {
		await caseLog.save(failed);
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Could not store that a member was not told about a warning');
	}
	return {row: failed, notified};
}

async function recordAudit(
	{guildId, userId}: SoverixCaseReader,
	targetId: UserID,
	changes: Array<{key: string; old_value?: unknown; new_value?: unknown}>,
	auditLogReason: string | null = null,
): Promise<void> {
	await getGuildAuditLogService().record({
		guildId,
		userId,
		action: AuditLogActionType.MEMBER_UPDATE,
		targetId,
		auditLogReason,
		changes,
	});
}

/** What the dialog of a warning shows. Who may only warn learns nothing about the earlier warnings, but the timeout. */
export async function previewSoverixWarning(
	reader: SoverixCaseReader,
	targetId: UserID,
	ref: SoverixCaseMessageRef | null,
): Promise<SoverixCaseWarnPreview> {
	const {guildId, access} = reader;
	await assertCollecting(guildId);
	if ((await findTarget(reader, targetId)).isBot) throw caseTargetInvalidError();
	const {escalation} = await getSoverixWordFilter(guildId);
	const {enabled, warnings: limit, timeout_minutes: minutes} = escalation;
	const [row, {count}, source] = await Promise.all([
		caseLog.getGuild(guildId),
		getSoverixMemberWarnings(guildId, targetId, escalation),
		ref && previewSoverixCaseSource(reader, targetId, ref),
	]);
	const isLast = enabled && count + 1 >= limit;
	return {
		reasons: soverixCaseSettings(row).reasons,
		active: access.view ? {count, limit: enabled ? limit : null, timeout_minutes: minutes} : null,
		times_out: isLast && (await wouldTimeOutSoverixMember(guildId, targetId, minutes)),
		message: source && {quote: source.quote},
	};
}

/** A warning by hand. When the case cannot be written, everything else still happens. */
export async function warnSoverixMember(
	reader: SoverixCaseReader,
	targetId: UserID,
	request: SoverixCaseWarnRequest,
): Promise<SoverixCaseWarnResponse> {
	const {guildId, userId, access} = reader;
	const {reason, counts, notify, message} = request;
	await assertCollecting(guildId);
	const target = await findTarget(reader, targetId);
	if (target.isBot) throw caseTargetInvalidError();
	if (!(await getGuildRepository().getMember(guildId, targetId))) throw new UnknownGuildMemberError();
	assertSoverixCaseText(reader, reason);
	const found = message ? await takeSoverixCaseSource(reader, targetId, message) : null;
	if (message && !found) throw caseMessageUnavailableError();
	const source = found && {...found, quote: message?.quote ? found.quote : null};
	const warningId = randomUUID();
	const row = await recordSoverixCase({
		guildId,
		kind: 'warning',
		source: 'moderator',
		userId: targetId,
		actorId: userId,
		text: reason,
		counts,
		warningId: counts ? warningId : null,
		notice: notify ? 'pending' : 'off',
		channelId: source?.channelId,
		messageId: source?.messageId,
		quote: source?.quote,
	});
	const {escalation} = await getSoverixWordFilter(guildId);
	const outcome = counts ? await countSoverixManualWarning(guildId, targetId, escalation, warningId) : null;
	await recordAudit(reader, targetId, [{key: AUDIT_KEYS.warned, new_value: row?.case_number ?? 0}], reason);
	const {row: told, notified} = await announceWarning(reader, target, request, row, outcome, source);
	// Who may only warn learns nothing about the earlier warnings.
	const shown = outcome && !access.view ? {...outcome, warnings: null, warning_limit: null} : outcome;
	return {case: told && (await mapOne(reader, told)), outcome: shown, notified};
}

/** For a member, or for somebody who left and has a history here. */
export async function addSoverixCaseNote(
	reader: SoverixCaseReader,
	targetId: UserID,
	text: string,
): Promise<SoverixCase> {
	const {guildId, userId} = reader;
	await assertCollecting(guildId);
	await findTarget(reader, targetId);
	const isKnown =
		(await getGuildRepository().getMember(guildId, targetId)) !== null ||
		(await caseLog.listNewestOf(guildId, targetId, 'member', Number.MAX_SAFE_INTEGER, 1)).length > 0;
	if (!isKnown) throw new UnknownGuildMemberError();
	assertSoverixCaseText(reader, text);
	return await mapOne(
		reader,
		await createSoverixCase({guildId, kind: 'note', source: 'moderator', userId: targetId, actorId: userId, text}),
	);
}

async function getOpenCase({guildId}: SoverixCaseReader, caseNumber: number): Promise<SoverixCaseRow> {
	const row = await caseLog.get(guildId, caseNumber);
	if (!row || row.created_at < (await cutoffOf(guildId))) throw caseUnknownError();
	return row;
}

/** Call it under the update lock of the guild. */
export async function editSoverixCase(
	reader: SoverixCaseReader,
	caseNumber: number,
	text: string,
): Promise<SoverixCase> {
	const {auth, guildId, userId} = reader;
	const row = await getOpenCase(reader, caseNumber);
	if (row.voided_at || !SOVERIX_CASE_VOIDABLE_KINDS.includes(row.kind)) throw caseNotEditableError();
	await assertBelowInSoverixCases(auth, guildId, userId, row.user_id);
	// The words of somebody else, or an automatic case.
	if (row.actor_id !== userId) await auth.checkPermission(Permissions.MANAGE_GUILD);
	if (row.text === text) return await mapOne(reader, row);
	assertSoverixCaseText(reader, text);
	const edited = {...row, text, edited_by: userId, edited_at: new Date()};
	await caseLog.save(edited);
	const isNote = row.kind === 'note';
	await recordAudit(reader, row.user_id, [
		{key: AUDIT_KEYS.edited, new_value: caseNumber},
		...(isNote ? [] : [{key: AUDIT_KEYS.reason, old_value: row.text, new_value: text}]),
	]);
	return await mapOne(reader, edited);
}

/** Call it under the update lock of the guild. A timeout or a ban that is running stays. */
export async function voidSoverixCase(reader: SoverixCaseReader, caseNumber: number): Promise<SoverixCaseVoidResponse> {
	const {auth, guildId, userId} = reader;
	const row = await getOpenCase(reader, caseNumber);
	if (row.voided_at || !SOVERIX_CASE_VOIDABLE_KINDS.includes(row.kind)) throw caseNotVoidableError();
	await assertBelowInSoverixCases(auth, guildId, userId, row.user_id);
	const voided = {...row, quote: null, voided_by: userId, voided_at: new Date()};
	let removed = false;
	if (row.warning_id) {
		const {escalation} = await getSoverixWordFilter(guildId);
		removed = await removeSoverixWarning(guildId, row.user_id, row.warning_id, escalation);
	}
	await caseLog.save(voided);
	await recordAudit(reader, row.user_id, [{key: AUDIT_KEYS.voided, new_value: caseNumber}]);
	if (row.kind === 'warning' && row.source === 'moderator') {
		try {
			await queueSoverixCaseNotice({
				event: 'voided',
				guild_id: guildId.toString(),
				user_id: row.user_id.toString(),
				actor_id: userId.toString(),
				case_number: caseNumber,
				reason: row.text ?? '',
				counts: row.counts,
				outcome: null,
				message: null,
				notice: null,
			});
		} catch (error) {
			Logger.warn({error, guildId: guildId.toString()}, 'Could not queue the log entry of a voided warning');
		}
	}
	return {case: await mapOne(reader, voided), warning_removed: removed};
}
