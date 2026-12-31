// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID, createUserID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import type {ChannelService} from '@app/api/channel/services/ChannelService';
import {getKVClient, getWorkerService} from '@app/api/middleware/ServiceRegistry';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {soverixApplicationUrl, soverixReviewUrl} from '@app/api/soverix_applications/SoverixApplicationOldClients';
import {soverixApplicationRepository as applications} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {findSoverixAutomationChannel} from '@app/api/soverix_automation/SoverixAutomationChannels';
import {sendSoverixAutomationMessage} from '@app/api/soverix_automation/SoverixAutomationSender';
import {nameSoverixMember} from '@app/api/soverix_automation/SoverixWordFilterLog';
import {isSoverixHomeTextBlocked} from '@app/api/soverix_server_home/SoverixServerHomeContent';
import {systemDmsHidden} from '@app/api/user/services/SystemDmMessage';
import {escapeSoverixAutomationName} from '@fluxer/constants/src/SoverixAutomationConstants';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';
import {seconds} from 'itty-time';

/*
 * The worker tells the applicant what became of the application, and the community that there are new ones. The
 * applicant never learns who decided, and the channel of the community never gets an answer.
 */

/** joined: they are a member. approved: they have to finish the join themselves. */
export type SoverixApplicationNoticeKind = 'joined' | 'approved' | 'rejected' | 'expired' | 'unused' | 'closed';

export interface SoverixApplicationNoticePayload {
	guild_id: string;
	user_id: string;
	application_id: string;
	kind: SoverixApplicationNoticeKind;
}

const STATE_TTL_SECONDS = seconds('7 days');

const TEXTS = {
	en: {
		community: 'A community',
		joined: (name: string) => `**${name}** accepted your application. You are a member now, welcome!`,
		approved: (name: string, url: string) =>
			`**${name}** accepted your application, but you could not be added yet. You can join within 30 days here: ${url}`,
		rejected: (name: string) => `**${name}** did not accept your application.`,
		reason: 'Reason',
		expired: (name: string, url: string) =>
			`Nobody decided about your application to **${name}** in 60 days, so it was closed and your answers were deleted. You can apply again: ${url}`,
		unused: (name: string, url: string) =>
			`You did not join **${name}** in the 30 days after your application was accepted, so it is not valid any more. You can apply again: ${url}`,
		closed: (name: string) =>
			`**${name}** does not take applications any more, so yours was closed and your answers were deleted.`,
		fresh: (count: number) => (count === 1 ? '**New application**' : `**${count} new applications**`),
		more: (count: number) => `and ${count} more`,
		open: 'Read and decide',
	},
	hu: {
		community: 'Egy szerver',
		joined: (name: string) => `**${name}**: elfogadták a jelentkezésedet. Mostantól tag vagy, üdv a szerveren!`,
		approved: (name: string, url: string) =>
			`**${name}**: elfogadták a jelentkezésedet, de most nem sikerült beléptetni. 30 napon belül itt léphetsz be: ${url}`,
		rejected: (name: string) => `**${name}**: a jelentkezésedet nem fogadták el.`,
		reason: 'Indok',
		expired: (name: string, url: string) =>
			`**${name}**: a jelentkezésedről 60 napig nem döntöttek, ezért lezárult, és a válaszaid törlődtek. Újra jelentkezhetsz: ${url}`,
		unused: (name: string, url: string) =>
			`**${name}**: az elfogadott jelentkezéseddel 30 napig nem léptél be, ezért már nem érvényes. Újra jelentkezhetsz: ${url}`,
		closed: (name: string) =>
			`**${name}**: a szerver már nem fogad jelentkezést, ezért a tiéd lezárult, és a válaszaid törlődtek.`,
		fresh: (count: number) => (count === 1 ? '**Új jelentkezés**' : `**${count} új jelentkezés**`),
		more: (count: number) => `és még ${count}`,
		open: 'Elolvasás és döntés',
	},
} as const;

const textsFor = (locale: string | null | undefined) => TEXTS[locale?.startsWith('hu') ? 'hu' : 'en'];

/** Sends it at most once, whatever happens to the job. Returns whether it was sent. */
export async function runSoverixApplicationNotice(
	sendDm: (userId: UserID, content: string) => Promise<boolean>,
	{guild_id, user_id, application_id, kind}: SoverixApplicationNoticePayload,
): Promise<boolean> {
	if (await systemDmsHidden()) return false;
	const guildId = createGuildID(BigInt(guild_id));
	const userId = createUserID(BigInt(user_id));
	const [guild, user, row] = await Promise.all([
		getGuildRepository().findUnique(guildId),
		getUserRepository().findUnique(userId),
		applications.get(guildId, userId),
	]);
	if (!guild || !user) return false;
	if (!(await getKVClient().setnx(`svx:app:notice:${application_id}:${kind}`, '1', STATE_TTL_SECONDS))) return false;
	const texts = textsFor(user.locale);
	const name = isSoverixHomeTextBlocked(guild.name) ? texts.community : escapeSoverixAutomationName(guild.name);
	const lines = [texts[kind](name, soverixApplicationUrl(guild_id))];
	// Not in the job: jobs are kept longer than a reason may be.
	if (kind === 'rejected' && row?.application_id === application_id && row.reason_shared && row.reason) {
		if (!isSoverixHomeTextBlocked(row.reason)) {
			lines.push(`${texts.reason}: ${escapeSoverixAutomationName(row.reason)}`);
		}
	}
	return await sendDm(userId, lines.join('\n'));
}

export const soverixApplicationNoticeTask: WorkerTaskHandler = async (payload) => {
	const {sendSoverixDmFromWorker} = await import('@app/api/soverix_automation/SoverixAutomationDm');
	await runSoverixApplicationNotice(sendSoverixDmFromWorker, payload as unknown as SoverixApplicationNoticePayload);
};

// New applications, in the channel of the community

/** One message in this time. Whatever comes in between goes into the next one. */
const PAUSE_SECONDS = 60;
const MAX_NAMES = 5;
const newKey = (guildId: GuildID | string) => `svx:app:new:${guildId}`;
const pendingKey = (guildId: GuildID | string) => `svx:app:new-pending:${guildId}`;
const pauseKey = (guildId: GuildID | string) => `svx:app:new-pause:${guildId}`;

export async function announceNewSoverixApplication(
	guildId: GuildID,
	userId: UserID,
	applicationId: string,
): Promise<void> {
	const kv = getKVClient();
	await kv.hset(newKey(guildId), userId.toString(), applicationId);
	await kv.expire(newKey(guildId), STATE_TTL_SECONDS);
	if (!(await kv.setnx(pendingKey(guildId), '1', PAUSE_SECONDS * 5))) return;
	const wait = Math.max(await kv.ttl(pauseKey(guildId)), 0);
	await getWorkerService().addJob(
		'soverixApplicationNews',
		{guild_id: guildId.toString()},
		wait > 0 ? {runAt: new Date(Date.now() + wait * 1000)} : undefined,
	);
}

/** Returns whether there is a message. */
export async function runSoverixApplicationNews(channelService: ChannelService, guild_id: string): Promise<boolean> {
	const kv = getKVClient();
	const guildId = createGuildID(BigInt(guild_id));
	// First: whoever applies from here on asks for a job of their own.
	await kv.del(pendingKey(guild_id));
	const noted = Object.entries(await kv.hgetall(newKey(guild_id)));
	if (noted.length === 0) return false;
	const settings = await applications.getGuild(guildId);
	const channel = settings?.channel_id ? await findSoverixAutomationChannel(guildId, settings.channel_id) : null;
	const fresh: Array<string> = [];
	for (const [userId, applicationId] of noted) {
		const row = await applications.get(guildId, createUserID(BigInt(userId)));
		if (row?.status === 'open' && row.application_id === applicationId) fresh.push(userId);
	}
	const forget = () => kv.hdel(newKey(guild_id), ...noted.map(([userId]) => userId));
	if (!settings || !channel || fresh.length === 0) {
		await forget();
		return false;
	}
	const users = getUserRepository();
	const chooser = settings.updated_by ? await users.findUnique(settings.updated_by) : null;
	const texts = textsFor(chooser?.locale);
	const names = await Promise.all(
		fresh
			.slice(0, MAX_NAMES)
			.map(async (id) => nameSoverixMember(id, await users.findUnique(createUserID(BigInt(id))))),
	);
	const rest = fresh.length - names.length;
	await kv.setex(pauseKey(guild_id), PAUSE_SECONDS, '1');
	await sendSoverixAutomationMessage(channelService, {
		channel,
		content: [
			texts.fresh(fresh.length),
			[...names, ...(rest > 0 ? [texts.more(rest)] : [])].join(', '),
			`${texts.open}: ${soverixReviewUrl(guild_id)}`,
		].join('\n'),
		mentionUserIds: [],
	});
	await forget();
	return true;
}

export const soverixApplicationNewsTask: WorkerTaskHandler = async (payload) => {
	const {getWorkerDependencies} = await import('@app/api/worker/WorkerContext');
	await runSoverixApplicationNews(getWorkerDependencies().channelService, String(payload.guild_id));
};
