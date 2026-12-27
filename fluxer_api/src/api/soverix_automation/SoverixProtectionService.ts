// SPDX-License-Identifier: AGPL-3.0-or-later

import {domainToUnicode} from 'node:url';
import {createGuildID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import {getGuildAuditLogService, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {assertSoverixAutomationEnabled} from '@app/api/soverix_automation/SoverixAutomationService';
import {soverixCaseRepository as caseLog} from '@app/api/soverix_automation/SoverixCaseRepository';
import {soverixProtectionCache} from '@app/api/soverix_automation/SoverixProtectionCache';
import {
	protectionDisabledError,
	protectionDomainInvalidError,
	protectionPartnerInvalidError,
	protectionTooManyError,
} from '@app/api/soverix_automation/SoverixProtectionErrors';
import {
	findSoverixInviteGuild,
	SOVERIX_ACTION_SEVERITY,
	SoverixLinkRules,
} from '@app/api/soverix_automation/SoverixProtectionLinkRules';
import {
	findSoverixLinks,
	parseSoverixDomain,
	parseSoverixInvite,
} from '@app/api/soverix_automation/SoverixProtectionLinks';
import {
	soverixProtectionRepository as protections,
	soverixProtectionSettings,
} from '@app/api/soverix_automation/SoverixProtectionRepository';
import {
	wordFilterLogChannelNeededError,
	wordFilterTimeoutForbiddenError,
} from '@app/api/soverix_automation/SoverixWordFilterErrors';
import {
	assertSoverixExemptions,
	assertSoverixLogChannel,
	assertSoverixWordFilterEnabled,
	findSoverixLogProblems,
	getSoverixWordFilter,
	newSoverixEntryId,
	uniqueSoverixIds,
} from '@app/api/soverix_automation/SoverixWordFilterService';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {
	SOVERIX_PROTECTION_AUDIT_KEYS as AUDIT_KEYS,
	SOVERIX_PROTECTION_MAX_DOMAINS,
	SOVERIX_PROTECTION_MAX_PARTNERS,
	SOVERIX_PROTECTION_RULES,
	type SoverixProtectionRule,
} from '@fluxer/constants/src/SoverixProtectionConstants';
import type {
	SoverixProtectionDomain,
	SoverixProtectionPartner,
	SoverixProtectionResponse,
	SoverixProtectionSettings,
	SoverixProtectionTestRequest,
	SoverixProtectionTestResponse,
	SoverixProtectionUpdateRequest,
} from '@fluxer/schema/src/domains/guild/SoverixProtectionSchemas';

/** Longer lists end with the number of the rest. */
const AUDIT_ENTRY_LIMIT = 20;

export async function assertSoverixProtectionEnabled(): Promise<void> {
	await assertSoverixAutomationEnabled();
	if (!(await protections.isSwitchedOn())) throw protectionDisabledError();
}

/** The warnings belong to both filters, and to the warnings that moderators give in the case log. */
export async function assertSoverixWarningsEnabled(): Promise<void> {
	await assertSoverixAutomationEnabled();
	if ((await protections.isSwitchedOn()) || (await caseLog.isSwitchedOn())) return;
	await assertSoverixWordFilterEnabled();
}

const partnerKey = ({platform, value}: Pick<SoverixProtectionPartner, 'platform' | 'value'>) => `${platform}:${value}`;

function applyDomains(
	current: ReadonlyArray<SoverixProtectionDomain>,
	{add, remove}: SoverixProtectionUpdateRequest['blocked'],
): Array<SoverixProtectionDomain> {
	const domains = new Map(current.filter(({id}) => !remove.includes(id)).map((entry) => [entry.domain, entry]));
	for (const text of add) {
		const domain = parseSoverixDomain(text);
		if (!domain) throw protectionDomainInvalidError({text});
		if (!domains.has(domain)) domains.set(domain, {id: newSoverixEntryId(), domain});
	}
	return [...domains.values()];
}

async function applyPartners(
	guildId: GuildID,
	current: ReadonlyArray<SoverixProtectionPartner>,
	{add, remove}: SoverixProtectionUpdateRequest['partners'],
): Promise<Array<SoverixProtectionPartner>> {
	const partners = new Map(current.filter(({id}) => !remove.includes(id)).map((entry) => [partnerKey(entry), entry]));
	for (const text of add) {
		const invite = parseSoverixInvite(text);
		if (!invite) throw protectionPartnerInvalidError({text});
		let value = invite.code;
		if (invite.platform === 'soverix') {
			const target = (await findSoverixInviteGuild(invite.code))?.guildId;
			// The own community needs no entry.
			if (!target || target === guildId) throw protectionPartnerInvalidError({text});
			value = target.toString();
		}
		const partner = {id: newSoverixEntryId(), platform: invite.platform, value};
		if (!partners.has(partnerKey(partner))) partners.set(partnerKey(partner), partner);
	}
	return [...partners.values()];
}

/** The settings after the request. */
async function applyRequest(
	guildId: GuildID,
	current: SoverixProtectionSettings,
	{
		log_channel_id,
		exempt_role_ids,
		exempt_channel_ids,
		blocked,
		allowed,
		partners,
		...rest
	}: SoverixProtectionUpdateRequest,
): Promise<SoverixProtectionSettings> {
	const next = {
		...rest,
		log_channel_id: log_channel_id?.toString() ?? null,
		exempt_role_ids: uniqueSoverixIds(exempt_role_ids),
		exempt_channel_ids: uniqueSoverixIds(exempt_channel_ids),
		blocked: applyDomains(current.blocked, blocked),
		allowed: applyDomains(current.allowed, allowed),
		partners: await applyPartners(guildId, current.partners, partners),
	};
	if (
		next.blocked.length > SOVERIX_PROTECTION_MAX_DOMAINS ||
		next.allowed.length > SOVERIX_PROTECTION_MAX_DOMAINS ||
		next.partners.length > SOVERIX_PROTECTION_MAX_PARTNERS
	) {
		throw protectionTooManyError();
	}
	return next;
}

const isLost = (old: ReadonlyArray<string>, now: ReadonlyArray<string>) => old.some((entry) => !now.includes(entry));
const domainsOf = (entries: ReadonlyArray<SoverixProtectionDomain>) => entries.map(({domain}) => domain);

/**
 * Whether the change makes the rules time out members in more cases, or for another length: see widensTimeouts of the
 * word filter. Any new number counts as more, whoever may not time out members can still turn a rule off.
 */
function widensTimeouts(
	previous: SoverixProtectionSettings,
	next: SoverixProtectionSettings,
	warningsTimeOut: boolean,
): boolean {
	const punishes = (settings: SoverixProtectionSettings, rule: SoverixProtectionRule) => {
		const {enabled, action} = settings[rule];
		return enabled && (action === 'timeout' || (action === 'warn' && warningsTimeOut));
	};
	const active = SOVERIX_PROTECTION_RULES.filter((rule) => punishes(next, rule));
	const reachesMore =
		(next.enabled && !previous.enabled) ||
		(previous.exempt_moderators && !next.exempt_moderators) ||
		isLost(previous.exempt_role_ids, next.exempt_role_ids) ||
		isLost(previous.exempt_channel_ids, next.exempt_channel_ids);
	const changesRule = (rule: SoverixProtectionRule) =>
		JSON.stringify(Object.entries(next[rule]).sort()) !== JSON.stringify(Object.entries(previous[rule]).sort());
	const changesLists = (rule: SoverixProtectionRule) =>
		(rule === 'invites' && isLost(previous.partners.map(partnerKey), next.partners.map(partnerKey))) ||
		(rule === 'pages' &&
			(isLost(domainsOf(next.blocked), domainsOf(previous.blocked)) ||
				isLost(domainsOf(previous.allowed), domainsOf(next.allowed))));
	return (
		next.timeout_minutes !== previous.timeout_minutes ||
		(active.length > 0 && reachesMore) ||
		active.some((rule) => changesRule(rule) || changesLists(rule))
	);
}

async function partnerLabel({platform, value}: SoverixProtectionPartner): Promise<string> {
	if (platform === 'discord') return `discord.gg/${value}`;
	if (platform === 'fluxer') return `fluxer.gg/${value}`;
	return (await getGuildRepository().findUnique(createGuildID(BigInt(value))))?.name ?? value;
}

const onOff = (enabled: boolean) => (enabled ? 'on' : 'off');

function auditSnapshot(settings: SoverixProtectionSettings): Record<string, unknown> {
	const {flood, repeat, mentions, invites, pages} = settings;
	return {
		[AUDIT_KEYS.enabled]: settings.enabled,
		[AUDIT_KEYS.log_channel_id]: settings.log_channel_id,
		[AUDIT_KEYS.timeout_minutes]: settings.timeout_minutes,
		[AUDIT_KEYS.exempt_moderators]: settings.exempt_moderators,
		[AUDIT_KEYS.exempt_role_ids]: settings.exempt_role_ids,
		[AUDIT_KEYS.exempt_channel_ids]: settings.exempt_channel_ids,
		[AUDIT_KEYS.flood]: `${onOff(flood.enabled)} ${flood.action} ${flood.messages}/${flood.seconds}`,
		[AUDIT_KEYS.repeat]: `${onOff(repeat.enabled)} ${repeat.action} ${repeat.count}/${repeat.seconds}/${repeat.min_length}`,
		[AUDIT_KEYS.mentions]: `${onOff(mentions.enabled)} ${mentions.action} ${mentions.max}`,
		[AUDIT_KEYS.invites]: `${onOff(invites.enabled)} ${invites.action}`,
		[AUDIT_KEYS.pages]: `${onOff(pages.enabled)} ${pages.action} ${pages.mode}`,
	};
}

function listChange(key: string, before: ReadonlyArray<string>, after: ReadonlyArray<string>) {
	const changes = [
		...after.filter((entry) => !before.includes(entry)).map((entry) => `+ ${entry}`),
		...before.filter((entry) => !after.includes(entry)).map((entry) => `- ${entry}`),
	];
	if (changes.length === 0) return [];
	const rest = changes.length - AUDIT_ENTRY_LIMIT;
	const shown = changes.slice(0, AUDIT_ENTRY_LIMIT).join(', ');
	return [{key, new_value: rest > 0 ? `${shown} +${rest}` : shown}];
}

/** Call it under the update lock of the guild. `mayTimeOut`: whether the user can time out members here. */
export async function updateSoverixProtection(
	guildId: GuildID,
	userId: UserID,
	request: SoverixProtectionUpdateRequest,
	mayTimeOut: () => Promise<boolean>,
): Promise<SoverixProtectionSettings> {
	const previous = soverixProtectionSettings(await protections.get(guildId));
	const next = await applyRequest(guildId, previous, request);
	const onlyLogs = SOVERIX_PROTECTION_RULES.some((rule) => next[rule].enabled && next[rule].action === 'log');
	if (next.enabled && !next.log_channel_id && onlyLogs) throw wordFilterLogChannelNeededError();
	await assertSoverixLogChannel(guildId, userId, previous, next);
	await assertSoverixExemptions(guildId, previous, next);
	const {escalation} = await getSoverixWordFilter(guildId);
	if (widensTimeouts(previous, next, escalation.enabled) && !(await mayTimeOut())) {
		throw wordFilterTimeoutForbiddenError();
	}
	const auditLog = getGuildAuditLogService();
	const labelsOf = async ({partners}: SoverixProtectionSettings) => await Promise.all(partners.map(partnerLabel));
	const changes = [
		...auditLog.computeChanges(auditSnapshot(previous), auditSnapshot(next)),
		...listChange(AUDIT_KEYS.blocked, domainsOf(previous.blocked), domainsOf(next.blocked)),
		...listChange(AUDIT_KEYS.allowed, domainsOf(previous.allowed), domainsOf(next.allowed)),
		...listChange(AUDIT_KEYS.partners, await labelsOf(previous), await labelsOf(next)),
	];
	if (changes.length === 0) return previous;
	await protections.save(guildId, userId, next);
	await soverixProtectionCache.changed();
	await auditLog.record({guildId, userId, action: AuditLogActionType.GUILD_UPDATE, targetId: guildId, changes});
	return next;
}

export async function getSoverixProtection(guildId: GuildID): Promise<SoverixProtectionSettings> {
	return soverixProtectionSettings(await protections.get(guildId));
}

export async function mapSoverixProtection(
	guildId: GuildID,
	settings: SoverixProtectionSettings,
): Promise<SoverixProtectionResponse> {
	const withLabel = (entry: SoverixProtectionDomain) => ({...entry, label: domainToUnicode(entry.domain)});
	return {
		...settings,
		blocked: settings.blocked.map(withLabel),
		allowed: settings.allowed.map(withLabel),
		partners: await Promise.all(
			settings.partners.map(async (partner) => ({...partner, label: await partnerLabel(partner)})),
		),
		escalation: (await getSoverixWordFilter(guildId)).escalation,
		warnings: await findSoverixLogProblems(guildId, settings.log_channel_id),
	};
}

/** The link rules on a text, with the unsaved settings. */
export async function testSoverixProtection(
	guildId: GuildID,
	{text, settings}: SoverixProtectionTestRequest,
): Promise<SoverixProtectionTestResponse> {
	const draft = await applyRequest(guildId, await getSoverixProtection(guildId), settings);
	const links = await new SoverixLinkRules(draft).judge(findSoverixLinks([text]), guildId);
	const actions = links.filter(({stopped}) => stopped).map(({kind}) => draft[kind].action);
	return {action: SOVERIX_ACTION_SEVERITY.findLast((action) => actions.includes(action)) ?? null, links};
}

/** Admin panel. */
export async function setSoverixProtectionSwitch(on: boolean): Promise<void> {
	await protections.setSwitchedOn(on);
	await soverixProtectionCache.changed();
}
