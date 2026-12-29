// SPDX-License-Identifier: AGPL-3.0-or-later

import {createUserID, type UserID} from '@app/api/BrandedTypes';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import type {GuildMember} from '@app/api/models/GuildMember';
import type {User} from '@app/api/models/User';
import {getSoverixLevelHotStore, type SoverixHomeWeek} from '@app/api/soverix_levels/SoverixLevelHotStore';
import {soverixLevelRepository as levels} from '@app/api/soverix_levels/SoverixLevelRepository';
import {lastUtcDays} from '@app/api/soverix_levels/SoverixLevelRules';
import {
	canSeeSoverixHomeNames,
	getSoverixHomeBase,
	hasSoverixHomeBase,
	type SoverixHomeBase,
} from '@app/api/soverix_server_home/SoverixServerHomeAccess';
import {isSoverixHomePersonShown} from '@app/api/soverix_server_home/SoverixServerHomePrivacy';
import {
	soverixServerHomeRepository as homes,
	type SoverixHomeRow,
} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import {isProfileHidden} from '@app/api/user/ProfileVisibility';
import {mapUserToPartialResponse} from '@app/api/user/UserMappers';
import {GuildFeatures} from '@fluxer/constants/src/GuildConstants';
import {
	SOVERIX_HOME_DAYS,
	SOVERIX_HOME_NEWCOMERS_SIZE,
	SOVERIX_HOME_RANKING_DEPTH,
	SOVERIX_HOME_RANKING_SIZE,
} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {UserFlags} from '@fluxer/constants/src/UserConstants';
import type {
	SoverixHomeNewcomersResponse,
	SoverixHomeOwnRank,
	SoverixHomeRankingResponse,
} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';

/**
 * With fewer people the ranking would tell too much about each of them. Only the server knows the number: with it a
 * member could work out how many others hide.
 */
const MINIMUM_PEOPLE = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Some newcomers may be gone or still wait for the base role. */
const NEWCOMER_CANDIDATES = SOVERIX_HOME_NEWCOMERS_SIZE * 5;

interface Person {
	member: GuildMember;
	user: User;
}

/**
 * The ones who may be named right now, in the given order: members with the base role who did not turn it off, and
 * whose profile is not hidden. Every list of the page goes through here.
 */
async function findPeople(base: SoverixHomeBase, userIds: ReadonlyArray<string>): Promise<Array<Person>> {
	const ids = userIds.map((id) => createUserID(BigInt(id)));
	const [users, members, shown] = await Promise.all([
		getUserRepository().listUsers(ids),
		Promise.all(ids.map((id) => getGuildRepository().getMember(base.guildId, id))),
		Promise.all(ids.map(isSoverixHomePersonShown)),
	]);
	const byId = new Map(users.map((user) => [user.id, user]));
	return members.flatMap((member, index) => {
		const user = member && byId.get(member.userId);
		if (!user || !shown[index] || !hasSoverixHomeBase(base, member)) return [];
		if (user.isBot || (user.flags & UserFlags.DELETED) !== 0n || isProfileHidden(user)) return [];
		return [{member, user}];
	});
}

const describe = ({member, user}: Person) => ({user: mapUserToPartialResponse(user), nick: member.nickname});

/** Percent of the first one, in steps of five and never nothing. */
const shareOf = (xp: number, first: number) => Math.max(5, Math.round((xp / first) * 20) * 5);

async function findOwnRank(
	userId: UserID,
	listed: SoverixHomeWeek['top'],
	ownXp: number | null,
): Promise<SoverixHomeOwnRank | null> {
	const index = listed.findIndex((entry) => entry.userId === userId.toString());
	if (index >= 0) return {rank: index + 1, hidden: false};
	if (ownXp === null) return null;
	const level = await levels.getLevel(userId);
	if (!level || level.excluded) return null;
	if (level.show_on_leaderboard) return {rank: null, hidden: false};
	const ahead = listed.filter((entry) => entry.xp > ownXp).length;
	return {rank: ahead < SOVERIX_HOME_RANKING_DEPTH ? ahead + 1 : null, hidden: true};
}

export async function getSoverixHomeRanking(
	row: SoverixHomeRow,
	viewer: GuildMember,
): Promise<SoverixHomeRankingResponse> {
	const base = await getSoverixHomeBase(row);
	if (!(await canSeeSoverixHomeNames(base, viewer))) return {state: 'locked'};
	const store = getSoverixLevelHotStore();
	if (!base || !store) return {state: 'gathering'};
	const week = await store.homeWeek(
		row.guild_id.toString(),
		lastUtcDays(Date.now(), SOVERIX_HOME_DAYS),
		SOVERIX_HOME_RANKING_DEPTH,
		viewer.userId.toString(),
	);
	const people = new Map(
		(
			await findPeople(
				base,
				week.top.map((entry) => entry.userId),
			)
		).map((person) => [person.user.id.toString(), person]),
	);
	const listed = week.top.filter((entry) => people.has(entry.userId));
	if (listed.length < MINIMUM_PEOPLE) return {state: 'gathering'};
	const appears = await isSoverixHomePersonShown(viewer.userId);
	return {
		state: 'ready',
		entries: listed.slice(0, SOVERIX_HOME_RANKING_SIZE).map(({userId, xp}, index) => ({
			...describe(people.get(userId)!),
			rank: index + 1,
			share: shareOf(xp, listed[0]!.xp),
		})),
		own: appears && hasSoverixHomeBase(base, viewer) ? await findOwnRank(viewer.userId, listed, week.ownXp) : null,
		...(!appears && {own_off: true as const}),
	};
}

/** During a raid the page does not present the raiders. */
export async function isSoverixHomeUnderRaid(row: SoverixHomeRow): Promise<boolean> {
	const guild = await getGuildRepository().findUnique(row.guild_id);
	return !guild || guild.features.has(GuildFeatures.RAID_DETECTED);
}

export async function getSoverixHomeNewcomers(
	row: SoverixHomeRow,
	viewer: GuildMember,
): Promise<SoverixHomeNewcomersResponse> {
	const base = await getSoverixHomeBase(row);
	if (!(await canSeeSoverixHomeNames(base, viewer))) return {state: 'locked'};
	const store = getSoverixLevelHotStore();
	if (!base || !store || (await isSoverixHomeUnderRaid(row))) return {state: 'ready', members: []};
	const since = Date.now() - SOVERIX_HOME_DAYS * DAY_MS;
	const people = await findPeople(base, await store.homeNewcomers(row.guild_id.toString(), since, NEWCOMER_CANDIDATES));
	return {
		state: 'ready',
		members: people
			.filter(({member}) => member.joinedAt.getTime() >= since)
			.slice(0, SOVERIX_HOME_NEWCOMERS_SIZE)
			.map((person) => ({...describe(person), joined_at: person.member.joinedAt.toISOString()})),
	};
}

/** For the data export: the points of the user of the last days, for every community that counts them. */
export async function exportSoverixHomeActivity(userId: UserID) {
	const store = getSoverixLevelHotStore();
	if (!store) return [];
	const guilds = await getGuildRepository().listUserGuilds(userId);
	const activity = await Promise.all(
		guilds.map(async ({id}) => ({
			guild_id: id.toString(),
			days: await store.homeActivityOf(id.toString(), userId.toString()),
		})),
	);
	return activity.filter(({days}) => days.length > 0);
}

/** For the data export. Null when the user never changed anything. */
export async function exportSoverixHomePerson(userId: UserID) {
	const row = await homes.getPerson(userId);
	return row && {shown: row.shown, updated_at: row.updated_at.toISOString()};
}
