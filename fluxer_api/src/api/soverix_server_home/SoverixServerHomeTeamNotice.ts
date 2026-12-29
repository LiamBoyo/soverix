// SPDX-License-Identifier: AGPL-3.0-or-later

import {createGuildID, createUserID, type UserID} from '@app/api/BrandedTypes';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {isSoverixHomeBlockOn, readSoverixHomeTeam} from '@app/api/soverix_server_home/SoverixServerHomeBlocks';
import {isSoverixHomeTextBlocked} from '@app/api/soverix_server_home/SoverixServerHomeContent';
import {describeSoverixHomeTeam} from '@app/api/soverix_server_home/SoverixServerHomePeople';
import {soverixServerHomeRepository as homes} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import {systemDmsHidden} from '@app/api/user/services/SystemDmMessage';
import {escapeSoverixAutomationName} from '@fluxer/constants/src/SoverixAutomationConstants';
import type {WorkerTaskHandler} from '@pkgs/worker/src/contracts/WorkerTask';
import {seconds} from 'itty-time';

/** Tells somebody that a community shows them in its team, and how to get out. The title is not quoted. */

export interface SoverixHomeTeamNoticePayload {
	guild_id: string;
	user_id: string;
}

/** Adding and removing somebody again and again must not flood them. */
const PAUSE_SECONDS = seconds('24 hours');

const TEXTS = {
	en: {
		community: 'A community',
		added: (name: string) => `**${name}** added you to its team, so its home page shows you now.`,
		leave: 'If you do not want that: open the home page of the community and choose “Leave the team” on your card.',
		never:
			'If you do not want to appear on the home page of any community: Settings → My Profile → “I appear on the home pages of communities”.',
	},
	hu: {
		community: 'Egy szerver',
		added: (name: string) =>
			`**${name}**: felvettek a szerver csapat\u00e1ba, ez\u00e9rt mostant\u00f3l megjelensz a kezd\u0151lapj\u00e1n.`,
		leave:
			'Ha ezt nem szeretn\u00e9d: nyisd meg a szerver kezd\u0151lapj\u00e1t, \u00e9s a saj\u00e1t k\u00e1rty\u00e1don v\u00e1laszd a \u201eLev\u00e9tel a csapatb\u00f3l\u201d gombot.',
		never:
			'Ha egyetlen szerver kezd\u0151lapj\u00e1n sem szeretn\u00e9l megjelenni: Be\u00e1ll\u00edt\u00e1sok \u2192 Profilom \u2192 \u201eMegjelenek a szerverek kezd\u0151lapj\u00e1n\u201d.',
	},
} as const;

/** Returns whether a message was sent. Throws when it has to be tried again. */
export async function runSoverixHomeTeamNotice(
	sendDm: (userId: UserID, content: string) => Promise<boolean>,
	{guild_id, user_id}: SoverixHomeTeamNoticePayload,
): Promise<boolean> {
	const guildId = createGuildID(BigInt(guild_id));
	const row = await homes.get(guildId);
	if (!isSoverixHomeBlockOn(row, 'team') || !(await homes.isEnabled()) || (await systemDmsHidden())) return false;
	const team = readSoverixHomeTeam(row).filter((member) => member.user_id === user_id);
	if (!(await describeSoverixHomeTeam(guildId, team)).some(({member}) => member)) return false;
	const userId = createUserID(BigInt(user_id));
	const [guild, user] = await Promise.all([
		getGuildRepository().findUnique(guildId),
		getUserRepository().findUnique(userId),
	]);
	if (!guild || !user) return false;
	const kv = getKVClient();
	const key = `svx:home:team-notice:${guild_id}:${user_id}`;
	if (!(await kv.setnx(key, '1', PAUSE_SECONDS))) return false;
	const texts = TEXTS[user.locale?.startsWith('hu') ? 'hu' : 'en'];
	const name = isSoverixHomeTextBlocked(guild.name) ? texts.community : escapeSoverixAutomationName(guild.name);
	if (await sendDm(userId, [texts.added(name), texts.leave, texts.never].join('\n'))) return true;
	await kv.del(key);
	throw new Error('Could not tell a member about the team of a server home');
}

export const soverixHomeTeamNoticeTask: WorkerTaskHandler = async (payload) => {
	const {sendSoverixDmFromWorker} = await import('@app/api/soverix_automation/SoverixAutomationDm');
	await runSoverixHomeTeamNotice(sendSoverixDmFromWorker, payload as unknown as SoverixHomeTeamNoticePayload);
};
