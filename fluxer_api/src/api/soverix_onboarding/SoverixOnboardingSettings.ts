// SPDX-License-Identifier: AGPL-3.0-or-later

import {createChannelID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import {getGuildAuditLogService, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {
	canEveryoneViewSoverixChannel,
	findSoverixGuildChannel,
	getSoverixEveryonePermissions,
} from '@app/api/soverix_automation/SoverixAutomationChannels';
import {wakeSoverixAutoRole} from '@app/api/soverix_automation/SoverixAutoRoleHooks';
import {
	soverixAutoRoleRepository as autoRoles,
	SOVERIX_AUTO_ROLE_EVERYONE,
} from '@app/api/soverix_automation/SoverixAutoRoleRepository';
import {areSoverixSelfAssignableRolesOn} from '@app/api/soverix_automation/SoverixAutoRoleService';
import {soverixOnboardingCache} from '@app/api/soverix_onboarding/SoverixOnboardingCache';
import {onboardingChannelUnavailableError, rulesEmptyError} from '@app/api/soverix_onboarding/SoverixOnboardingErrors';
import {getSoverixOnboardingImage} from '@app/api/soverix_onboarding/SoverixOnboardingImage';
import {
	soverixOnboardingRepository as onboarding,
	type SoverixOnboardingGuildRow,
} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';
import {
	hasSoverixRules,
	readSoverixOnboardingSections,
	type SoverixOnboardingStoredSection,
	writeSoverixOnboardingSections,
} from '@app/api/soverix_onboarding/SoverixOnboardingSections';
import {offeredSoverixRoleSections} from '@app/api/soverix_onboarding/SoverixOnboardingService';
import {getSoverixViewableChannels} from '@app/api/soverix_server_home/SoverixServerHomeAccess';
import {
	assertSoverixHomeNoticeAllowed,
	isSoverixHomeTextBlocked,
} from '@app/api/soverix_server_home/SoverixServerHomeContent';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {ChannelTypes} from '@fluxer/constants/src/ChannelConstants';
import {guildOffersSelfAssignableRoles} from '@fluxer/constants/src/SelfAssignableRoleRules';
import {
	SOVERIX_ONBOARDING_AUDIT_KEYS,
	SOVERIX_ONBOARDING_SECTION_TYPES,
	type SoverixOnboardingSectionType,
} from '@fluxer/constants/src/SoverixOnboardingConstants';
import type {
	SoverixOnboardingSettingsResponse,
	SoverixOnboardingUpdateRequest,
	SoverixOnboardingWarning,
} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';

type Sections = ReadonlyArray<SoverixOnboardingStoredSection>;

const sectionOf = (sections: Sections, type: SoverixOnboardingSectionType) =>
	sections.find((section) => section.type === type);

/** What is written in a section, without its switch. */
const contentOf = (sections: Sections, type: SoverixOnboardingSectionType): string => {
	const {title, text, rules, role_section_ids: roles, channels} = sectionOf(sections, type) ?? {};
	return JSON.stringify([title, text, rules, roles, channels]);
};

const textsOf = ({title, text, rules, channels}: SoverixOnboardingStoredSection): Array<string> =>
	[
		title,
		text,
		...(rules ?? []).flatMap((rule) => [rule.title, rule.text]),
		...(channels ?? []).map((channel) => channel.text),
	].filter((value): value is string => Boolean(value));

function mergeSections(
	previous: Sections,
	requested: NonNullable<SoverixOnboardingUpdateRequest['sections']>,
): Array<SoverixOnboardingStoredSection> {
	const next = requested.map(({type, enabled, ...content}): SoverixOnboardingStoredSection => {
		const section: SoverixOnboardingStoredSection = {...sectionOf(previous, type), type, enabled};
		if (type === 'intro') {
			if (content.title !== undefined) section.title = content.title;
			if (content.text !== undefined) section.text = content.text;
		}
		if (type === 'rules' && content.rules) section.rules = content.rules;
		if (type === 'roles' && content.role_section_ids !== undefined) {
			section.role_section_ids = content.role_section_ids?.map(String) ?? null;
		}
		if (type === 'channels' && content.channels) {
			section.channels = content.channels.map(({channel_id: id, text}) => ({channel_id: id.toString(), text}));
		}
		return section;
	});
	return [...next, ...previous.filter((section) => !next.some(({type}) => type === section.type))];
}

async function assertAllowed(guildId: GuildID, userId: UserID, previous: Sections, next: Sections): Promise<void> {
	for (const section of next) {
		if (section.type === 'rules' && section.enabled && !section.rules?.length) throw rulesEmptyError();
		if (contentOf(previous, section.type) === contentOf(next, section.type)) continue;
		for (const text of textsOf(section)) await assertSoverixHomeNoticeAllowed(guildId, userId, text);
	}
	const channelsOf = (sections: Sections) => sections.flatMap(({channels}) => channels ?? []);
	const known = new Set(channelsOf(previous).map((channel) => channel.channel_id));
	const added = channelsOf(next).filter((channel) => !known.has(channel.channel_id));
	if (added.length === 0) return;
	const viewable = await getSoverixViewableChannels(guildId, userId);
	for (const {channel_id: id} of added) {
		const channelId = createChannelID(BigInt(id));
		const channel = viewable.has(channelId) ? await findSoverixGuildChannel(guildId, channelId) : null;
		if (!channel || channel.type === ChannelTypes.GUILD_CATEGORY) {
			throw onboardingChannelUnavailableError({channel_id: id});
		}
	}
}

const auditSnapshot = (row: SoverixOnboardingGuildRow | null): Record<string, unknown> => ({
	[SOVERIX_ONBOARDING_AUDIT_KEYS.enabled]: row?.enabled ?? false,
	[SOVERIX_ONBOARDING_AUDIT_KEYS.sections]:
		readSoverixOnboardingSections(row)
			.flatMap(({type, enabled}) => (enabled ? type : []))
			.join(', ') || null,
});

/** Call it under the update lock of the guild. */
export async function updateSoverixOnboarding(
	guildId: GuildID,
	userId: UserID,
	request: SoverixOnboardingUpdateRequest,
): Promise<void> {
	const row = await onboarding.getGuild(guildId);
	const previous = readSoverixOnboardingSections(row);
	const sections = request.sections ? mergeSections(previous, request.sections) : previous;
	await assertAllowed(guildId, userId, previous, sections);
	const rulesChanged = contentOf(previous, 'rules') !== contentOf(sections, 'rules');
	const updated: SoverixOnboardingGuildRow = {
		guild_id: guildId,
		enabled: request.enabled ?? row?.enabled ?? false,
		sections: writeSoverixOnboardingSections(row, sections),
		rules_version: (row?.rules_version ?? 0) + (rulesChanged ? 1 : 0),
		rules_since: row?.rules_since ?? null,
		updated_by: userId,
		updated_at: new Date(),
	};
	const hadRules = hasSoverixRules(row);
	const hasRules = hasSoverixRules(updated);
	// Everybody who is in the community at this moment stays free.
	if (!hasRules) updated.rules_since = null;
	else if (!hadRules || !updated.rules_since) updated.rules_since = new Date();
	await onboarding.upsertGuild(updated);
	await soverixOnboardingCache.changed();
	// The automatic roles may wait for the rules.
	if (hadRules !== hasRules && (await autoRoles.getGuild(guildId))?.enabled) {
		await wakeSoverixAutoRole(guildId, SOVERIX_AUTO_ROLE_EVERYONE);
	}
	const auditLog = getGuildAuditLogService();
	const changes = [
		...(auditLog.computeChanges(auditSnapshot(row), auditSnapshot(updated)) ?? []),
		// Only that it changed: the texts can be long, and the log is kept for long.
		...SOVERIX_ONBOARDING_SECTION_TYPES.filter((type) => contentOf(previous, type) !== contentOf(sections, type)).map(
			(type) => ({key: SOVERIX_ONBOARDING_AUDIT_KEYS[type], new_value: true}),
		),
	];
	if (changes.length === 0) return;
	await auditLog.record({guildId, userId, action: AuditLogActionType.GUILD_UPDATE, targetId: guildId, changes});
}

async function findWarnings(guildId: GuildID, sections: Sections): Promise<Array<SoverixOnboardingWarning>> {
	const warnings: Array<SoverixOnboardingWarning> = [];
	if (sectionOf(sections, 'rules')?.rules?.length === 0) warnings.push({code: 'rules_empty'});
	const guild = await getGuildRepository().findUnique(guildId);
	const roles = sectionOf(sections, 'roles');
	if (guild && roles) {
		const on = guildOffersSelfAssignableRoles(guild.features) && (await areSoverixSelfAssignableRolesOn());
		if (!on) warnings.push({code: 'roles_off'});
		else if ((await offeredSoverixRoleSections(guild, roles)).length === 0) warnings.push({code: 'roles_empty'});
	}
	const everyone = await getSoverixEveryonePermissions(guildId);
	for (const {channel_id: id} of sectionOf(sections, 'channels')?.channels ?? []) {
		const channel = await findSoverixGuildChannel(guildId, createChannelID(BigInt(id)));
		if (!channel) warnings.push({code: 'channel_missing', channel_id: id});
		else if (!canEveryoneViewSoverixChannel(channel, guildId, everyone)) {
			warnings.push({code: 'channel_hidden', channel_id: id});
		}
	}
	for (const section of sections) {
		if (textsOf(section).some(isSoverixHomeTextBlocked)) warnings.push({code: 'content_blocked', type: section.type});
	}
	return warnings;
}

export async function getSoverixOnboardingSettings(guildId: GuildID): Promise<SoverixOnboardingSettingsResponse> {
	const row = await onboarding.getGuild(guildId);
	const sections = readSoverixOnboardingSections(row);
	return {
		enabled: row?.enabled ?? false,
		sections,
		image: await getSoverixOnboardingImage(guildId),
		rules_version: row?.rules_version ?? 0,
		warnings: await findWarnings(guildId, sections),
	};
}
