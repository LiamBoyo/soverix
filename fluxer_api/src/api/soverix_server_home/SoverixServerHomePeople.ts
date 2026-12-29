// SPDX-License-Identifier: AGPL-3.0-or-later

import {createUserID, type GuildID, type UserID} from '@app/api/BrandedTypes';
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
import {
	readSoverixHomeTeam,
	type SoverixHomeStoredTeamMember,
} from '@app/api/soverix_server_home/SoverixServerHomeBlocks';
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
	SoverixHomeTeamMember,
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
 * The ones who may be named right now, in the given order: members who did not turn it off, whose profile is not
 * hidden, and who have the base role if one is given. Every list of the page goes through here.
 */
async function findPeople(
	guildId: GuildID,
	userIds: ReadonlyArray<string>,
	base: SoverixHomeBase | null,
): Promise<Array<Person>> {
	const ids = userIds.map((id) => createUserID(BigInt(id)));
	const [users, members, shown] = await Promise.all([
		getUserRepository().listUsers(ids),
		Promise.all(ids.map((id) => getGuildRepository().getMember(guildId, id))),
		Promise.all(ids.map(isSoverixHomePersonShown)),
	]);
	const byId = new Map(users.map((user) => [user.id, user]));
	return members.flatMap((member, index) => {
		const user = member && byId.get(member.userId);
		if (!user || !shown[index] || (base && !hasSoverixHomeBase(base, member))) return [];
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
				row.guild_id,
				week.top.map((entry) => entry.userId),
				base,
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
	const candidates = await store.homeNewcomers(row.guild_id.toString(), since, NEWCOMER_CANDIDATES);
	const people = await findPeople(row.guild_id, candidates, base);
	return {
		state: 'ready',
		members: people
			.filter(({member}) => member.joinedAt.getTime() >= since)
			.slice(0, SOVERIX_HOME_NEWCOMERS_SIZE)
			.map((person) => ({...describe(person), joined_at: person.member.joinedAt.toISOString()})),
	};
}

/** The team in its order. The base role does not matter here: the community itself presents these members. */
export async function describeSoverixHomeTeam(
	guildId: GuildID,
	team: ReadonlyArray<SoverixHomeStoredTeamMember>,
): Promise<Array<SoverixHomeTeamMember>> {
	const people = await findPeople(
		guildId,
		team.flatMap(({user_id: id}) => id ?? []),
		null,
	);
	return team.map(({entry_id, user_id, title, added_at}) => {
		const person = people.find(({user}) => user.id.toString() === user_id);
		const present = person && person.member.joinedAt.getTime() <= added_at;
		return {entry_id, title, member: present ? describe(person) : null};
	});
}

/** Whether the community may add this member to its team. */
export async function canJoinSoverixHomeTeam(guildId: GuildID, userId: string): Promise<boolean> {
	const [person] = await findPeople(guildId, [userId], null);
	return person !== undefined && !(await homes.hasLeftTeam(person.user.id, guildId));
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

/** For the data export. Null when there is nothing to tell. */
export async function exportSoverixHomePerson(userId: UserID) {
	const [person, leftTeams, guilds] = await Promise.all([
		homes.getPerson(userId),
		homes.listLeftTeams(userId),
		getGuildRepository().listUserGuilds(userId),
	]);
	const teams = await Promise.all(
		guilds.map(async ({id}) =>
			readSoverixHomeTeam(await homes.get(id))
				.filter((member) => member.user_id === userId.toString())
				.map(({title, added_at}) => ({
					guild_id: id.toString(),
					title,
					added_at: new Date(added_at).toISOString(),
				})),
		),
	);
	if (!person && leftTeams.length === 0 && teams.flat().length === 0) return null;
	return {
		shown: person?.shown ?? true,
		updated_at: person?.updated_at.toISOString() ?? null,
		teams: teams.flat(),
		left_teams: leftTeams.map((row) => ({
			guild_id: row.guild_id.toString(),
			guild_name: row.guild_name,
			left_at: row.left_at.toISOString(),
		})),
	};
}
