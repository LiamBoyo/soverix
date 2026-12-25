// SPDX-License-Identifier: AGPL-3.0-or-later

import {createChannelID, createGuildID, createMessageID, createUserID} from '@app/api/BrandedTypes';
import {Config} from '@app/api/Config';
import type {ChannelService} from '@app/api/channel/services/ChannelService';
import {getChannelRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {findSoverixAutomationChannel} from '@app/api/soverix_automation/SoverixAutomationChannels';
import {sendSoverixAutomationMessage} from '@app/api/soverix_automation/SoverixAutomationSender';
import {
	soverixWordFilterSettings,
	soverixWordFilterRepository as wordFilters,
} from '@app/api/soverix_automation/SoverixWordFilterRepository';
import {escapeSoverixAutomationName} from '@fluxer/constants/src/SoverixAutomationConstants';
import {
	type SoverixWordFilterAction,
	type SoverixWordFilterMode,
	splitSoverixMinutes,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {SoverixWordFilterOutcome} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';

/* The worker writes the log. The text of the message is never in the job or in the log, and the rule is masked. */

export interface SoverixWordFilterLogPayload {
	guild_id: string;
	channel_id: string;
	user_id: string;
	/** The message to link to, when there is one. */
	message_id: string | null;
	/** Masked. */
	rule: string;
	mode: SoverixWordFilterMode;
	action: SoverixWordFilterAction;
	edited: boolean;
	/** Missing in a job of an older API. */
	outcome?: SoverixWordFilterOutcome | null;
	/** More matches of this user are left out for a minute. */
	last: boolean;
}

const TEXTS = {
	en: {
		title: 'Word filter',
		channel: 'Channel',
		rule: 'Rule',
		action: 'Action',
		message: 'Message',
		word: 'whole word',
		prefix: 'start of a word',
		contains: 'part of a word',
		block: 'message blocked',
		blockEdit: 'edit blocked',
		log: 'only logged',
		warning: 'warning',
		timeout: 'timeout',
		kept: 'timeout not needed, a longer one is running',
		protected: 'no timeout, the owner and administrators are never timed out',
		failed: 'the timeout failed',
		minute: 'min',
		hour: 'h',
		day: 'd',
		last: 'More matches of this member are not logged for a minute.',
	},
	hu: {
		title: 'Szófigyelő',
		channel: 'Csatorna',
		rule: 'Szabály',
		action: 'Intézkedés',
		message: 'Üzenet',
		word: 'pontos szó',
		prefix: 'szó eleje',
		contains: 'részszöveg',
		block: 'üzenet blokkolva',
		blockEdit: 'szerkesztés blokkolva',
		log: 'csak naplózva',
		warning: 'figyelmeztetés',
		timeout: 'ideiglenes korlátozás',
		kept: 'már hosszabb ideiglenes korlátozás alatt áll',
		protected: 'nincs korlátozás, mert tulajdonosra és adminisztrátorra nem alkalmazható',
		failed: 'az ideiglenes korlátozás nem sikerült',
		minute: 'perc',
		hour: 'óra',
		day: 'nap',
		last: 'A tag további találatai egy percig nem kerülnek a naplóba.',
	},
} as const;

function describeAction(texts: (typeof TEXTS)['en' | 'hu'], payload: SoverixWordFilterLogPayload): string {
	if (payload.action === 'log') return texts.log;
	const parts: Array<string> = [payload.edited ? texts.blockEdit : texts.block];
	const {warnings, warning_limit, timeout, timeout_minutes} = payload.outcome ?? {};
	if (warnings) parts.push(`${texts.warning} (${warning_limit ? `${warnings}/${warning_limit}` : warnings})`);
	if (timeout === 'applied' && timeout_minutes) {
		const {count, unit} = splitSoverixMinutes(timeout_minutes);
		parts.push(`${texts.timeout} (${count} ${texts[unit]})`);
	} else if (timeout && timeout !== 'applied') {
		parts.push(texts[timeout]);
	}
	return parts.join(', ');
}

export async function sendSoverixWordFilterLog(
	channelService: ChannelService,
	payload: SoverixWordFilterLogPayload,
): Promise<boolean> {
	const guildId = createGuildID(BigInt(payload.guild_id));
	const row = await wordFilters.get(guildId);
	const {log_channel_id: logChannelId, enabled} = soverixWordFilterSettings(row);
	if (!row || !enabled || !logChannelId) return false;
	const logChannel = await findSoverixAutomationChannel(guildId, createChannelID(BigInt(logChannelId)));
	if (!logChannel) return false;
	const users = getUserRepository();
	const [author, editor] = await Promise.all([
		users.findUnique(createUserID(BigInt(payload.user_id))),
		row.updated_by ? users.findUnique(row.updated_by) : null,
	]);
	// The language of whoever set the filter up: a community has none of its own.
	const texts = TEXTS[editor?.locale?.startsWith('hu') ? 'hu' : 'en'];
	const name = author ? ` (${escapeSoverixAutomationName(author.username)})` : '';
	const lines = [
		`**${texts.title}** · <@${payload.user_id}>${name}`,
		`${texts.channel}: <#${payload.channel_id}>`,
		`${texts.rule}: \`${payload.rule.replaceAll('`', "'")}\` (${texts[payload.mode]})`,
		`${texts.action}: ${describeAction(texts, payload)}`,
	];
	if (payload.message_id) {
		const channelId = createChannelID(BigInt(payload.channel_id));
		const message = await getChannelRepository().messages.getMessage(
			channelId,
			createMessageID(BigInt(payload.message_id)),
		);
		if (message) {
			const base = Config.endpoints.webApp.replace(/\/$/u, '');
			lines.push(`${texts.message}: ${base}/channels/${payload.guild_id}/${payload.channel_id}/${payload.message_id}`);
		}
	}
	if (payload.last) lines.push(texts.last);
	// Mentions nobody: the name is a link, not a notification.
	await sendSoverixAutomationMessage(channelService, {
		channel: logChannel,
		content: lines.join('\n'),
		mentionUserIds: [],
	});
	return true;
}

export const soverixWordFilterLogTask: WorkerTaskHandler = async (payload) => {
	const {getWorkerDependencies} = await import('@app/api/worker/WorkerContext');
	await sendSoverixWordFilterLog(
		getWorkerDependencies().channelService,
		payload as unknown as SoverixWordFilterLogPayload,
	);
};
