// SPDX-License-Identifier: AGPL-3.0-or-later

import {createChannelID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import {contentModerationService} from '@app/api/infrastructure/ContentModerationService';
import {getGatewayService} from '@app/api/middleware/ServiceRegistry';
import {getGuildAuditLogService} from '@app/api/middleware/ServiceSingletons';
import {
	canEveryoneViewSoverixChannel,
	findSoverixAutomationChannel,
	findSoverixGuildChannel,
	getSoverixEveryonePermissions,
} from '@app/api/soverix_automation/SoverixAutomationChannels';
import {
	automationChannelForbiddenError,
	automationChannelUnavailableError,
	automationDisabledError,
	automationIncompleteError,
	automationLinkUnavailableError,
} from '@app/api/soverix_automation/SoverixAutomationErrors';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import type {SoverixAutomationGuildRow} from '@app/api/soverix_automation/SoverixAutomationTables';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {
	SOVERIX_AUTOMATION_MODULES,
	type SoverixAutomationModule,
	soverixAutomationAuditKey,
	soverixAutomationChannelLinks,
} from '@fluxer/constants/src/SoverixAutomationConstants';
import type {
	SoverixAutomationMessageModule,
	SoverixAutomationSettingsResponse,
	SoverixAutomationUpdateRequest,
	SoverixAutomationWarning,
} from '@fluxer/schema/src/domains/guild/SoverixAutomationSchemas';

export async function assertSoverixAutomationEnabled(): Promise<void> {
	if (!(await automation.isEnabled())) throw automationDisabledError();
}

export function soverixAutomationModule(
	row: SoverixAutomationGuildRow | null,
	module: SoverixAutomationModule,
): SoverixAutomationMessageModule {
	return {
		enabled: row?.[`${module}_enabled`] ?? false,
		channel_id: row?.[`${module}_channel_id`]?.toString() ?? null,
		text: row?.[`${module}_text`] ?? '',
	};
}

const sameModule = (a: SoverixAutomationMessageModule, b: SoverixAutomationMessageModule) =>
	a.enabled === b.enabled && a.channel_id === b.channel_id && a.text === b.text;

export async function assertSoverixAutomationModuleAllowed(
	guildId: GuildID,
	userId: UserID,
	module: SoverixAutomationModule,
	previous: SoverixAutomationMessageModule,
	next: SoverixAutomationMessageModule,
): Promise<void> {
	if (next.enabled && (!next.channel_id || !next.text)) throw automationIncompleteError(module);
	// The request filter already checks every body. This keeps the rule when the route or the field name changes.
	contentModerationService.scanText(next.text, {
		userId,
		guildId,
		channelId: null,
		messageId: null,
		surface: 'message_content',
	});
	if (next.channel_id && (next.enabled || next.channel_id !== previous.channel_id)) {
		const channelId = createChannelID(BigInt(next.channel_id));
		if (!(await findSoverixAutomationChannel(guildId, channelId))) throw automationChannelUnavailableError(module);
		// Nobody may write through the system account where they cannot write themselves.
		const permissions = await getGatewayService().getUserPermissions({guildId, userId, channelId});
		const needed = Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES;
		if ((permissions & Permissions.ADMINISTRATOR) === 0n && (permissions & needed) !== needed) {
			throw automationChannelForbiddenError(module);
		}
	}
	if (next.text === previous.text) return;
	for (const id of soverixAutomationChannelLinks(next.text)) {
		if (!(await findSoverixGuildChannel(guildId, createChannelID(BigInt(id))))) {
			throw automationLinkUnavailableError(module, id);
		}
	}
}

function auditSnapshot(row: SoverixAutomationGuildRow | null): Record<string, unknown> {
	const snapshot: Record<string, unknown> = {};
	for (const module of SOVERIX_AUTOMATION_MODULES) {
		const {enabled, channel_id: channelId, text} = soverixAutomationModule(row, module);
		snapshot[soverixAutomationAuditKey(module, 'enabled')] = enabled;
		snapshot[soverixAutomationAuditKey(module, 'channel_id')] = channelId;
		snapshot[soverixAutomationAuditKey(module, 'text')] = text || null;
	}
	return snapshot;
}

/** Call it under the update lock of the guild. */
export async function updateSoverixAutomation(
	guildId: GuildID,
	userId: UserID,
	request: SoverixAutomationUpdateRequest,
): Promise<SoverixAutomationGuildRow | null> {
	const row = await automation.getGuild(guildId);
	const modules = {
		welcome: soverixAutomationModule(row, 'welcome'),
		goodbye: soverixAutomationModule(row, 'goodbye'),
	};
	let changed = false;
	for (const module of SOVERIX_AUTOMATION_MODULES) {
		const wanted = request[module];
		if (!wanted) continue;
		const next = {enabled: wanted.enabled, channel_id: wanted.channel_id?.toString() ?? null, text: wanted.text};
		if (sameModule(modules[module], next)) continue;
		await assertSoverixAutomationModuleAllowed(guildId, userId, module, modules[module], next);
		modules[module] = next;
		changed = true;
	}
	if (!changed) return row;
	const channelOf = (module: SoverixAutomationModule) => {
		const id = modules[module].channel_id;
		return id === null ? null : createChannelID(BigInt(id));
	};
	const updated: SoverixAutomationGuildRow = {
		guild_id: guildId,
		welcome_enabled: modules.welcome.enabled,
		welcome_channel_id: channelOf('welcome'),
		welcome_text: modules.welcome.text || null,
		goodbye_enabled: modules.goodbye.enabled,
		goodbye_channel_id: channelOf('goodbye'),
		goodbye_text: modules.goodbye.text || null,
		updated_by: userId,
		updated_at: new Date(),
	};
	await automation.upsertGuild(updated);
	const auditLog = getGuildAuditLogService();
	await auditLog.record({
		guildId,
		userId,
		action: AuditLogActionType.GUILD_UPDATE,
		targetId: guildId,
		changes: auditLog.computeChanges(auditSnapshot(row), auditSnapshot(updated)),
	});
	return updated;
}

async function moduleWarnings(
	guildId: GuildID,
	module: SoverixAutomationModule,
	settings: SoverixAutomationMessageModule,
	everyone: bigint,
): Promise<Array<SoverixAutomationWarning>> {
	const warnings: Array<SoverixAutomationWarning> = [];
	if (settings.channel_id) {
		const channel = await findSoverixAutomationChannel(guildId, createChannelID(BigInt(settings.channel_id)));
		if (!channel) {
			warnings.push({module, code: 'channel_missing', channel_id: settings.channel_id});
		} else if (!canEveryoneViewSoverixChannel(channel, guildId, everyone)) {
			warnings.push({module, code: 'channel_hidden', channel_id: settings.channel_id});
		}
	}
	for (const id of soverixAutomationChannelLinks(settings.text)) {
		const channel = await findSoverixGuildChannel(guildId, createChannelID(BigInt(id)));
		if (!channel) {
			warnings.push({module, code: 'link_missing', channel_id: id});
		} else if (!canEveryoneViewSoverixChannel(channel, guildId, everyone)) {
			warnings.push({module, code: 'link_hidden', channel_id: id});
		}
	}
	return warnings;
}

export async function mapSoverixAutomationSettings(
	guildId: GuildID,
	row: SoverixAutomationGuildRow | null,
): Promise<SoverixAutomationSettingsResponse> {
	const welcome = soverixAutomationModule(row, 'welcome');
	const goodbye = soverixAutomationModule(row, 'goodbye');
	const everyone = await getSoverixEveryonePermissions(guildId);
	return {
		welcome,
		goodbye,
		warnings: [
			...(await moduleWarnings(guildId, 'welcome', welcome, everyone)),
			...(await moduleWarnings(guildId, 'goodbye', goodbye, everyone)),
		],
	};
}
