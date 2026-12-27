// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID, type GuildID} from '@app/api/BrandedTypes';
import {SYSTEM_USER_ID} from '@app/api/constants/Core';
import {Logger} from '@app/api/Logger';
import {
	countSoverixLogLine,
	isModerator,
	isPlaceExempt,
	SOVERIX_LOG_DELAY_MS,
	SOVERIX_LOG_LINES_PER_MINUTE,
	type SoverixCheckedMessage,
} from '@app/api/soverix_automation/SoverixCheckedMessage';
import {type ActiveSoverixProtection, soverixProtectionCache} from '@app/api/soverix_automation/SoverixProtectionCache';
import {SoverixProtectionBlockedError} from '@app/api/soverix_automation/SoverixProtectionErrors';
import {SOVERIX_ACTION_SEVERITY} from '@app/api/soverix_automation/SoverixProtectionLinkRules';
import {findSoverixLinks} from '@app/api/soverix_automation/SoverixProtectionLinks';
import type {SoverixProtectionLogPayload} from '@app/api/soverix_automation/SoverixProtectionLog';
import {
	soverixWordFilterSettings,
	soverixWordFilterRepository as wordFilters,
} from '@app/api/soverix_automation/SoverixWordFilterRepository';
import {
	SOVERIX_PROTECTION_WAVE_SECONDS,
	type SoverixProtectionRule,
} from '@fluxer/constants/src/SoverixProtectionConstants';
import type {SoverixWordFilterAction} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {SoverixWordFilterOutcome} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {ms} from 'itty-time';

/*
 * The message protection: which rule a message breaks, and what follows. SoverixWordFilterHooks calls it before
 * anything is stored. It fails open: an error of its own never stops a message. Bots and webhooks are not checked.
 */

interface Hit {
	rule: SoverixProtectionRule;
	/** What the log shows: the site or the invite. */
	detail: string | null;
}

interface Checked extends Hit {
	message: SoverixCheckedMessage;
	guildId: GuildID;
	protection: ActiveSoverixProtection;
	action: SoverixWordFilterAction;
}

const isWave = (rule: SoverixProtectionRule) => rule === 'flood' || rule === 'repeat';
const attemptOf = ({edited, messageId, nonce}: SoverixCheckedMessage) =>
	edited ? `edit:${messageId}` : (nonce ?? null);

async function punish({message, guildId, protection, rule, action}: Checked): Promise<SoverixWordFilterOutcome | null> {
	if (action !== 'warn' && action !== 'timeout') return null;
	const userId = message.user.id;
	const [sanctions, spam] = await Promise.all([
		import('@app/api/soverix_automation/SoverixWordFilterSanctions'),
		import('@app/api/soverix_automation/SoverixProtectionSpam'),
	]);
	if (isWave(rule)) {
		if (!(await spam.claimSoverixWavePunishment(guildId, userId, action))) return null;
	} else {
		const attempt = attemptOf(message);
		const texts = [...message.texts(), ...message.urls()].filter((text): text is string => Boolean(text));
		if (attempt && !(await sanctions.claimSoverixWordFilterMessage(guildId, userId, attempt, texts))) return null;
	}
	// The warnings of both filters are counted together, by the rule of the word filter.
	const {escalation} = soverixWordFilterSettings(await wordFilters.get(guildId));
	return await sanctions.applySoverixWordFilterSanction(
		guildId,
		userId,
		{action, timeoutMinutes: protection.settings.timeout_minutes},
		escalation,
		'Soverix message protection',
		{rule, channelId: message.authChannel.channel.id},
	);
}

async function enqueueLog(checked: Checked, outcome: SoverixWordFilterOutcome | null): Promise<void> {
	const {message, guildId, rule, action, detail} = checked;
	const {user, authChannel, messageId, edited} = message;
	try {
		const {getWorkerService} = await import('@app/api/middleware/ServiceRegistry');
		const payload: SoverixProtectionLogPayload = {
			guild_id: guildId.toString(),
			channel_id: authChannel.channel.id.toString(),
			user_id: user.id.toString(),
			// A blocked new message never exists.
			message_id: action !== 'log' && !edited ? null : (messageId?.toString() ?? null),
			rule,
			action,
			detail,
			edited,
			outcome,
			wave: null,
			last: false,
		};
		let delay = SOVERIX_LOG_DELAY_MS;
		if (rule === 'flood' || rule === 'repeat') {
			// One entry for all of them, when the wave is over.
			const {addToSoverixWave} = await import('@app/api/soverix_automation/SoverixProtectionSpam');
			const {id, isNew} = await addToSoverixWave(guildId, user.id, rule, authChannel.channel.id, outcome);
			if (!isNew) return;
			payload.wave = id;
			delay += SOVERIX_PROTECTION_WAVE_SECONDS * ms('1 second');
		} else {
			const line = await countSoverixLogLine('mp', guildId, user.id);
			// A timeout is always worth a line.
			if (line > SOVERIX_LOG_LINES_PER_MINUTE && outcome?.timeout !== 'applied') return;
			payload.last = line === SOVERIX_LOG_LINES_PER_MINUTE;
		}
		await getWorkerService().addJob('soverixProtectionLog', {...payload}, {runAt: new Date(Date.now() + delay)});
	} catch (error) {
		Logger.warn({error, guildId: guildId.toString()}, 'Could not queue a log message of the message protection');
	}
}

/** Throws only SoverixProtectionBlockedError. */
async function check(
	message: SoverixCheckedMessage,
	find: (protection: ActiveSoverixProtection, guildId: GuildID) => Promise<Array<Hit>>,
): Promise<void> {
	const {user, authChannel} = message;
	const {guild} = authChannel;
	if (!guild || user.isBot || user.id === SYSTEM_USER_ID) return;
	let blockedBy: SoverixProtectionRule | null = null;
	let outcome: SoverixWordFilterOutcome | null = null;
	try {
		const guildId = createGuildID(BigInt(guild.id));
		const protection = soverixProtectionCache.get(guildId);
		if (!protection || isPlaceExempt(authChannel, protection.settings)) return;
		const {settings} = protection;
		const severityOf = ({rule}: Hit) => SOVERIX_ACTION_SEVERITY.indexOf(settings[rule].action);
		// The strongest one, and the first of equals.
		const [hit] = (await find(protection, guildId)).sort((a, b) => severityOf(b) - severityOf(a));
		if (!hit || (settings.exempt_moderators && (await isModerator(authChannel)))) return;
		const checked: Checked = {...hit, message, guildId, protection, action: settings[hit.rule].action};
		if (checked.action !== 'log') {
			blockedBy = hit.rule;
			outcome = await punish(checked);
		}
		if (settings.log_channel_id) void enqueueLog(checked, outcome);
	} catch (error) {
		Logger.error({error, guildId: guild.id, blockedBy}, 'The message protection failed');
	}
	if (blockedBy) throw new SoverixProtectionBlockedError(blockedBy, outcome);
}

export async function checkSoverixLinks(message: SoverixCheckedMessage): Promise<void> {
	await check(message, async ({links: rules}, guildId) => {
		if (!rules.active) return [];
		let links = findSoverixLinks([...message.texts(), ...message.urls()]);
		if (links.length > 0 && message.previous) {
			// An older link stays when something else is edited.
			const known = new Set(findSoverixLinks(message.previous()).map(({key}) => key));
			links = links.filter(({key}) => !known.has(key));
		}
		const judged = await rules.judge(links, guildId);
		return judged.filter(({stopped}) => stopped).map(({kind, text}) => ({rule: kind, detail: text}));
	});
}

export async function checkSoverixSpam(message: SoverixCheckedMessage): Promise<void> {
	await check(message, async ({settings}, guildId) => {
		if (!settings.flood.enabled && !settings.repeat.enabled && !settings.mentions.enabled) return [];
		const {findSoverixSpam} = await import('@app/api/soverix_automation/SoverixProtectionSpam');
		const {user, content, repeatable} = message;
		const broken = await findSoverixSpam(guildId, user.id, settings, {
			attempt: attemptOf(message),
			content,
			repeatable,
		});
		return broken.map((rule) => ({rule, detail: null}));
	});
}
