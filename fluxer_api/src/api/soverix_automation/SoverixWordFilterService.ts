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

const newId = () => randomBytes(6).toString('hex');
const uniqueIds = (ids: ReadonlyArray<bigint>) => [...new Set(ids.map(String))].sort();

/** The settings after the request. A word that is in the list already takes the new mode and action. */
function applyRequest(
	current: SoverixWordFilterSettings,
	request: SoverixWordFilterUpdateRequest,
): SoverixWordFilterSettings {
	const entries = new Map(current.entries.map((entry) => [entry.id, entry]));
	for (const id of request.entries.remove) entries.delete(id);
	for (const {id, mode, action} of request.entries.change) {
		const entry = entries.get(id);
		if (entry) entries.set(id, {...entry, mode, action});
	}
	const byKey = new Map([...entries.values()].map((entry) => [soverixWordFilterKey(entry.text), entry.id]));
	for (const {text, mode, action} of request.entries.add) {
		const key = soverixWordFilterKey(text);
		const id = byKey.get(key) ?? newId();
		byKey.set(key, id);
		entries.set(id, {id, text: entries.get(id)?.text ?? text, mode, action});
	}
	const removed = new Set(request.allowed.remove);
	const allowed = new Map(
		current.allowed.filter(({id}) => !removed.has(id)).map((word) => [soverixWordFilterKey(word.text), word]),
	);
	for (const text of request.allowed.add) {
		const key = soverixWordFilterKey(text);
		if (key !== '' && !allowed.has(key)) allowed.set(key, {id: newId(), text});
	}
	return {
		enabled: request.enabled,
		log_channel_id: request.log_channel_id?.toString() ?? null,
		action: request.action,
		accents: request.accents,
		exempt_moderators: request.exempt_moderators,
		exempt_role_ids: uniqueIds(request.exempt_role_ids),
		exempt_channel_ids: uniqueIds(request.exempt_channel_ids),
		entries: [...entries.values()],
		allowed: [...allowed.values()],
	};
}

const usesLog = ({action, entries}: SoverixWordFilterSettings) =>
	entries.some((entry) => (entry.action ?? action) === 'log');

async function assertExemptions(
	guildId: GuildID,
	previous: SoverixWordFilterSettings,
	next: SoverixWordFilterSettings,
): Promise<void> {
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
	if (next.log_channel_id && (next.log_channel_id !== previous.log_channel_id || (next.enabled && !previous.enabled))) {
		const channelId = createChannelID(BigInt(next.log_channel_id));
		if (!(await findSoverixAutomationChannel(guildId, channelId))) throw wordFilterChannelUnavailableError();
		// Nobody may write through the system account where they cannot write themselves.
		const permissions = await getGatewayService().getUserPermissions({guildId, userId, channelId});
		const needed = Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES;
		if ((permissions & Permissions.ADMINISTRATOR) === 0n && (permissions & needed) !== needed) {
			throw wordFilterChannelForbiddenError();
		}
	}
	await assertExemptions(guildId, previous, next);
}

function auditSnapshot(settings: SoverixWordFilterSettings): Record<string, unknown> {
	return {
		[AUDIT_KEYS.enabled]: settings.enabled,
		[AUDIT_KEYS.log_channel_id]: settings.log_channel_id,
		[AUDIT_KEYS.action]: settings.action,
		[AUDIT_KEYS.accents]: settings.accents,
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
	const describe = ({text, mode, action}: SoverixWordFilterEntry) =>
		`${maskSoverixWord(text)} (${action ? `${mode}, ${action}` : mode})`;
	const list = (words: Array<string>, key: string) => (words.length > 0 ? [{key, new_value: auditWords(words)}] : []);
	const allowedOf = (settings: SoverixWordFilterSettings) => auditWords(settings.allowed.map(({text}) => text));
	return [
		...list(next.entries.filter(({id}) => !before.has(id)).map(describe), AUDIT_KEYS.added),
		...list(
			next.entries
				.filter((entry) => {
					const old = before.get(entry.id);
					return old && (old.mode !== entry.mode || old.action !== entry.action);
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

/** Call it under the update lock of the guild. */
export async function updateSoverixWordFilter(
	guildId: GuildID,
	userId: UserID,
	request: SoverixWordFilterUpdateRequest,
): Promise<SoverixWordFilterSettings> {
	const previous = soverixWordFilterSettings(await wordFilters.get(guildId));
	const next = applyRequest(previous, request);
	await assertAllowed(guildId, userId, previous, next);
	const auditLog = getGuildAuditLogService();
	const changes = [
		...auditLog.computeChanges(auditSnapshot(previous), auditSnapshot(next)),
		...wordChanges(previous, next),
	];
	if (changes.length === 0) return previous;
	await wordFilters.save(guildId, userId, next);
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
	const warnings: SoverixWordFilterResponse['warnings'] = [];
	if (settings.log_channel_id) {
		const channel = await findSoverixAutomationChannel(guildId, createChannelID(BigInt(settings.log_channel_id)));
		if (!channel) warnings.push('log_missing');
		else if (canEveryoneViewSoverixChannel(channel, guildId, await getSoverixEveryonePermissions(guildId))) {
			warnings.push('log_public');
		}
	}
	return {...settings, warnings};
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
