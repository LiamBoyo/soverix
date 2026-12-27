// SPDX-License-Identifier: AGPL-3.0-or-later

import {randomBytes} from 'node:crypto';
import {createChannelID, createRoleID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import {getGuildAuditLogService, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {
	canEveryoneViewSoverixChannel,
	findSoverixAutomationChannel,
	findSoverixGuildChannel,
	getSoverixEveryonePermissions,
} from '@app/api/soverix_automation/SoverixAutomationChannels';
import {assertSoverixAutomationEnabled} from '@app/api/soverix_automation/SoverixAutomationService';
import {soverixWordFilterCache} from '@app/api/soverix_automation/SoverixWordFilterCache';
import {
	wordFilterChannelForbiddenError,
	wordFilterChannelUnavailableError,
	wordFilterDisabledError,
	wordFilterEntryInvalidError,
	wordFilterExemptionInvalidError,
	wordFilterLogChannelNeededError,
	wordFilterTimeoutForbiddenError,
	wordFilterTooManyError,
} from '@app/api/soverix_automation/SoverixWordFilterErrors';
import {
	isSoverixWordFilterEntryValid,
	SoverixWordFilterMatcher,
	soverixWordFilterKey,
} from '@app/api/soverix_automation/SoverixWordFilterMatcher';
import {
	soverixWordFilterSettings,
	soverixWordFilterRepository as wordFilters,
} from '@app/api/soverix_automation/SoverixWordFilterRepository';
import {rescaleSoverixWarnings} from '@app/api/soverix_automation/SoverixWordFilterWarnings';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {
	SOVERIX_WORD_FILTER_AUDIT_KEYS as AUDIT_KEYS,
	maskSoverixWord,
	SOVERIX_WORD_FILTER_MAX_ALLOWED,
	SOVERIX_WORD_FILTER_MAX_ENTRIES,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {
	SoverixWordFilterEntry,
	SoverixWordFilterResponse,
	SoverixWordFilterSettings,
	SoverixWordFilterTestRequest,
	SoverixWordFilterTestResponse,
	SoverixWordFilterUpdateRequest,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';

const TEST_MATCH_LIMIT = 10;
/** Longer lists end with the number of the rest. */
const AUDIT_WORD_LIMIT = 20;

export async function assertSoverixWordFilterEnabled(): Promise<void> {
	await assertSoverixAutomationEnabled();
	if (!(await wordFilters.isSwitchedOn())) throw wordFilterDisabledError();
}

export const newSoverixEntryId = () => randomBytes(6).toString('hex');
export const uniqueSoverixIds = (ids: ReadonlyArray<bigint>) => [...new Set(ids.map(String))].sort();

/** The settings after the request. A word that is in the list already takes the new mode and action. */
function applyRequest(
	current: SoverixWordFilterSettings,
	request: SoverixWordFilterUpdateRequest,
): SoverixWordFilterSettings {
	const entries = new Map(current.entries.map((entry) => [entry.id, entry]));
	for (const id of request.entries.remove) entries.delete(id);
	for (const {id, mode, action, timeout_minutes} of request.entries.change) {
		const entry = entries.get(id);
		if (entry)
			entries.set(id, {
				...entry,
				mode,
				action,
				timeout_minutes: timeout_minutes === undefined ? entry.timeout_minutes : timeout_minutes,
			});
	}
	const byKey = new Map([...entries.values()].map((entry) => [soverixWordFilterKey(entry.text), entry.id]));
	for (const {text, mode, action, timeout_minutes} of request.entries.add) {
		const key = soverixWordFilterKey(text);
		const id = byKey.get(key) ?? newSoverixEntryId();
		byKey.set(key, id);
		entries.set(id, {id, text: entries.get(id)?.text ?? text, mode, action, timeout_minutes: timeout_minutes ?? null});
	}
	const removed = new Set(request.allowed.remove);
	const allowed = new Map(
		current.allowed.filter(({id}) => !removed.has(id)).map((word) => [soverixWordFilterKey(word.text), word]),
	);
	for (const text of request.allowed.add) {
		const key = soverixWordFilterKey(text);
		if (key !== '' && !allowed.has(key)) allowed.set(key, {id: newSoverixEntryId(), text});
	}
	return {
		enabled: request.enabled,
		log_channel_id: request.log_channel_id?.toString() ?? null,
		log_full_words: request.log_full_words ?? current.log_full_words,
		action: request.action,
		timeout_minutes: request.timeout_minutes ?? current.timeout_minutes,
		escalation: request.escalation ?? current.escalation,
		accents: request.accents,
		check_nicknames: request.check_nicknames ?? current.check_nicknames,
		check_thread_names: request.check_thread_names ?? current.check_thread_names,
		check_webhooks: request.check_webhooks ?? current.check_webhooks,
		exempt_moderators: request.exempt_moderators,
		exempt_role_ids: uniqueSoverixIds(request.exempt_role_ids),
		exempt_channel_ids: uniqueSoverixIds(request.exempt_channel_ids),
		entries: [...entries.values()],
		allowed: [...allowed.values()],
	};
}

const usesLog = ({action, entries}: SoverixWordFilterSettings) =>
	entries.some((entry) => (entry.action ?? action) === 'log');

/** Every rule that can end in a timeout, in a form that can be compared. */
function timeoutRules(settings: SoverixWordFilterSettings): Set<string> {
	const rules = new Set<string>();
	for (const {text, mode, action: own, timeout_minutes} of settings.entries) {
		const action = own ?? settings.action;
		if (action === 'timeout') rules.add(JSON.stringify([text, mode, timeout_minutes ?? settings.timeout_minutes]));
		if (action === 'warn' && settings.escalation.enabled) rules.add(JSON.stringify([text, mode, 'escalation']));
	}
	return rules;
}

/**
 * Whether the change makes the filter time out members in more cases, or for another length. Without this check
 * "manage the community" would be a way around "time out members". Taking a timeout away needs nothing more.
 */
function widensTimeouts(previous: SoverixWordFilterSettings, next: SoverixWordFilterSettings): boolean {
	const before = timeoutRules(previous);
	const after = timeoutRules(next);
	const lost = (old: ReadonlyArray<string>, now: ReadonlyArray<string>) => old.some((id) => !now.includes(id));
	const reachesMore =
		(next.enabled && !previous.enabled) ||
		next.accents !== previous.accents ||
		(next.check_thread_names && !previous.check_thread_names) ||
		(previous.exempt_moderators && !next.exempt_moderators) ||
		lost(previous.exempt_role_ids, next.exempt_role_ids) ||
		lost(previous.exempt_channel_ids, next.exempt_channel_ids) ||
		lost(
			previous.allowed.map(({id}) => id),
			next.allowed.map(({id}) => id),
		);
	return (
		// A shorter window ends warnings that count now. Only who can time out members may clear them.
		next.escalation.hours !== previous.escalation.hours ||
		next.timeout_minutes !== previous.timeout_minutes ||
		(next.action === 'timeout' && previous.action !== 'timeout') ||
		(next.escalation.enabled && JSON.stringify(next.escalation) !== JSON.stringify(previous.escalation)) ||
		[...after].some((rule) => !before.has(rule)) ||
		(after.size > 0 && reachesMore)
	);
}

type Exemptions = Pick<SoverixWordFilterSettings, 'exempt_role_ids' | 'exempt_channel_ids'>;
type LogChoice = Pick<SoverixWordFilterSettings, 'enabled' | 'log_channel_id'>;

export async function assertSoverixExemptions(guildId: GuildID, previous: Exemptions, next: Exemptions): Promise<void> {
	// One that was deleted since it was saved is harmless, and must not block the next save.
	const added = (key: 'exempt_role_ids' | 'exempt_channel_ids') =>
		next[key].filter((id) => !previous[key].includes(id));
	for (const id of added('exempt_role_ids')) {
		const role =
			id === guildId.toString() ? null : await getGuildRepository().getRole(createRoleID(BigInt(id)), guildId);
		if (!role) throw wordFilterExemptionInvalidError({role_id: id});
	}
	for (const id of added('exempt_channel_ids')) {
		if (!(await findSoverixGuildChannel(guildId, createChannelID(BigInt(id))))) {
			throw wordFilterExemptionInvalidError({channel_id: id});
		}
	}
}

export async function assertSoverixLogChannel(
	guildId: GuildID,
	userId: UserID,
	previous: LogChoice,
	next: LogChoice,
): Promise<void> {
	if (!next.log_channel_id) return;
	if (next.log_channel_id === previous.log_channel_id && (previous.enabled || !next.enabled)) return;
	const channelId = createChannelID(BigInt(next.log_channel_id));
	if (!(await findSoverixAutomationChannel(guildId, channelId))) throw wordFilterChannelUnavailableError();
	// Nobody may write through the system account where they cannot write themselves.
	const permissions = await getGatewayService().getUserPermissions({guildId, userId, channelId});
	const needed = Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES;
	if ((permissions & Permissions.ADMINISTRATOR) === 0n && (permissions & needed) !== needed) {
		throw wordFilterChannelForbiddenError();
	}
}

/** log_missing: the log channel is gone. log_public: @everyone can read it. */
export async function findSoverixLogProblems(
	guildId: GuildID,
	logChannelId: string | null,
): Promise<Array<'log_missing' | 'log_public'>> {
	if (!logChannelId) return [];
	const channel = await findSoverixAutomationChannel(guildId, createChannelID(BigInt(logChannelId)));
	if (!channel) return ['log_missing'];
	const everyone = await getSoverixEveryonePermissions(guildId);
	return canEveryoneViewSoverixChannel(channel, guildId, everyone) ? ['log_public'] : [];
}

async function assertAllowed(
	guildId: GuildID,
	userId: UserID,
	previous: SoverixWordFilterSettings,
	next: SoverixWordFilterSettings,
): Promise<void> {
	if (next.entries.length > SOVERIX_WORD_FILTER_MAX_ENTRIES || next.allowed.length > SOVERIX_WORD_FILTER_MAX_ALLOWED) {
		throw wordFilterTooManyError();
	}
	const invalid = next.entries.find((entry) => !isSoverixWordFilterEntryValid(entry.text, entry.mode));
	if (invalid) throw wordFilterEntryInvalidError({text: invalid.text});
	if (next.enabled && !next.log_channel_id && usesLog(next)) throw wordFilterLogChannelNeededError();
	await assertSoverixLogChannel(guildId, userId, previous, next);
	await assertSoverixExemptions(guildId, previous, next);
}

function auditSnapshot(settings: SoverixWordFilterSettings): Record<string, unknown> {
	const {enabled, warnings, hours, timeout_minutes} = settings.escalation;
	return {
		[AUDIT_KEYS.enabled]: settings.enabled,
		[AUDIT_KEYS.log_channel_id]: settings.log_channel_id,
		[AUDIT_KEYS.log_full_words]: settings.log_full_words,
		[AUDIT_KEYS.action]: settings.action,
		[AUDIT_KEYS.timeout_minutes]: settings.timeout_minutes,
		[AUDIT_KEYS.escalation]: `${enabled ? 'on' : 'off'} ${warnings}/${hours}/${timeout_minutes}`,
		[AUDIT_KEYS.accents]: settings.accents,
		[AUDIT_KEYS.check_nicknames]: settings.check_nicknames,
		[AUDIT_KEYS.check_thread_names]: settings.check_thread_names,
		[AUDIT_KEYS.check_webhooks]: settings.check_webhooks,
		[AUDIT_KEYS.exempt_moderators]: settings.exempt_moderators,
		[AUDIT_KEYS.exempt_role_ids]: settings.exempt_role_ids,
		[AUDIT_KEYS.exempt_channel_ids]: settings.exempt_channel_ids,
	};
}

function auditWords(words: ReadonlyArray<string>): string {
	const shown = words.slice(0, AUDIT_WORD_LIMIT).join(', ');
	return words.length > AUDIT_WORD_LIMIT ? `${shown} +${words.length - AUDIT_WORD_LIMIT}` : shown;
}

function wordChanges(previous: SoverixWordFilterSettings, next: SoverixWordFilterSettings) {
	const before = new Map(previous.entries.map((entry) => [entry.id, entry]));
	const after = new Set(next.entries.map(({id}) => id));
	const describe = ({text, mode, action, timeout_minutes}: SoverixWordFilterEntry) => {
		const length = action === 'timeout' && timeout_minutes ? ` ${timeout_minutes}` : '';
		return `${maskSoverixWord(text)} (${action ? `${mode}, ${action}${length}` : mode})`;
	};
	const list = (words: Array<string>, key: string) => (words.length > 0 ? [{key, new_value: auditWords(words)}] : []);
	const allowedOf = (settings: SoverixWordFilterSettings) => auditWords(settings.allowed.map(({text}) => text));
	return [
		...list(next.entries.filter(({id}) => !before.has(id)).map(describe), AUDIT_KEYS.added),
		...list(
			next.entries
				.filter((entry) => {
					const old = before.get(entry.id);
					return (
						old &&
						(old.mode !== entry.mode || old.action !== entry.action || old.timeout_minutes !== entry.timeout_minutes)
					);
				})
				.map(describe),
			AUDIT_KEYS.changed,
		),
		...list(previous.entries.filter(({id}) => !after.has(id)).map(describe), AUDIT_KEYS.removed),
		...(JSON.stringify(previous.allowed) === JSON.stringify(next.allowed)
			? []
			: [{key: AUDIT_KEYS.allowed, old_value: allowedOf(previous), new_value: allowedOf(next)}]),
	];
}

/**
 * Call it under the update lock of the guild. `mayTimeOut`: whether the user can time out members here. `mayReset`:
 * whether they can clear warnings, a shorter window does that.
 */
export async function updateSoverixWordFilter(
	guildId: GuildID,
	userId: UserID,
	request: SoverixWordFilterUpdateRequest,
	mayTimeOut: () => Promise<boolean>,
	mayReset: () => Promise<boolean> = mayTimeOut,
): Promise<SoverixWordFilterSettings> {
	const previous = soverixWordFilterSettings(await wordFilters.get(guildId));
	const next = applyRequest(previous, request);
	await assertAllowed(guildId, userId, previous, next);
	if (widensTimeouts(previous, next) && !(await mayTimeOut())) throw wordFilterTimeoutForbiddenError();
	if (next.escalation.hours < previous.escalation.hours && !(await mayReset())) throw wordFilterTimeoutForbiddenError();
	const auditLog = getGuildAuditLogService();
	const changes = [
		...auditLog.computeChanges(auditSnapshot(previous), auditSnapshot(next)),
		...wordChanges(previous, next),
	];
	if (changes.length === 0) return previous;
	await wordFilters.save(guildId, userId, next);
	await rescaleSoverixWarnings(guildId, previous.escalation.hours, next.escalation.hours);
	await soverixWordFilterCache.changed();
	await auditLog.record({guildId, userId, action: AuditLogActionType.GUILD_UPDATE, targetId: guildId, changes});
	return next;
}

export async function getSoverixWordFilter(guildId: GuildID): Promise<SoverixWordFilterSettings> {
	return soverixWordFilterSettings(await wordFilters.get(guildId));
}

export async function mapSoverixWordFilter(
	guildId: GuildID,
	settings: SoverixWordFilterSettings,
): Promise<SoverixWordFilterResponse> {
	return {...settings, warnings: await findSoverixLogProblems(guildId, settings.log_channel_id)};
}

export async function testSoverixWordFilter(
	guildId: GuildID,
	{text, settings}: SoverixWordFilterTestRequest,
): Promise<SoverixWordFilterTestResponse> {
	const draft = applyRequest(await getSoverixWordFilter(guildId), settings);
	if (draft.entries.length > SOVERIX_WORD_FILTER_MAX_ENTRIES) throw wordFilterTooManyError();
	return new SoverixWordFilterMatcher(draft).explain(text, TEST_MATCH_LIMIT);
}

/** Admin panel. */
export async function setSoverixWordFilterSwitch(on: boolean): Promise<void> {
	await wordFilters.setSwitchedOn(on);
	await soverixWordFilterCache.changed();
}
