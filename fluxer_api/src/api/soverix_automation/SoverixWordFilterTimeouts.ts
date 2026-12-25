// SPDX-License-Identifier: AGPL-3.0-or-later

import {createUserID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import {mapUserToPartialResponse} from '@app/api/user/UserMappers';
import {
	SOVERIX_WORD_FILTER_WARNINGS_PAGE_SIZE as PAGE_SIZE,
	SOVERIX_WORD_FILTER_TIMEOUT_MAX_MINUTES,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {SoverixWordFilterTimeoutsPage} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';

/*
 * Who was timed out by the word filter, by the end of the timeout: svx:wf:timedout:<guild> in Valkey. It only tells
 * where to look. Whether a timeout is running, and until when, is always read from the member: moderators can end or
 * change it anywhere. Ending one is the ordinary member update of upstream, with its permissions and audit log.
 */

const TTL_SECONDS = SOVERIX_WORD_FILTER_TIMEOUT_MAX_MINUTES * 60;
/** How often a page is read again because somebody on it is not timed out any more. */
const MAX_ROUNDS = 5;

const indexKey = (guildId: GuildID) => `svx:wf:timedout:${guildId}`;

/** Never throws: the timeout itself is stored already. */
export async function rememberSoverixTimeout(guildId: GuildID, userId: UserID, until: Date): Promise<void> {
	try {
		const kv = getKVClient();
		const key = indexKey(guildId);
		const ended = await kv.zrangebyscore(key, '-inf', Date.now());
		if (ended.length > 0) await kv.zrem(key, ...ended);
		await kv.zadd(key, until.getTime(), userId.toString());
		await kv.expire(key, TTL_SECONDS);
	} catch (error) {
		Logger.error({error, guildId: guildId.toString()}, 'Could not list a timeout of the word filter');
	}
}

/** The one that ends first comes first. `canRemove`: whether the reader may end the timeout of this member. */
export async function listSoverixTimeouts(
	guildId: GuildID,
	page: number,
	canRemove: (userId: UserID) => Promise<boolean>,
): Promise<SoverixWordFilterTimeoutsPage> {
	const kv = getKVClient();
	const key = indexKey(guildId);
	for (let round = 1; ; round++) {
		const listed = await kv.zrangebyscore(key, Date.now() + 1, '+inf');
		const pages = Math.max(1, Math.ceil(listed.length / PAGE_SIZE));
		const shown = Math.min(page, pages);
		const ids = listed.slice((shown - 1) * PAGE_SIZE, shown * PAGE_SIZE).map((id) => createUserID(BigInt(id)));
		const members = await Promise.all(
			ids.map(async (id) => ({
				id,
				until: (await getGuildRepository().getMember(guildId, id))?.communicationDisabledUntil ?? null,
			})),
		);
		const running = members.flatMap(({id, until}) => (until && until.getTime() > Date.now() ? [{id, until}] : []));
		const over = members.filter(({id}) => !running.some((member) => member.id === id));
		if (over.length > 0) {
			await kv.zrem(key, ...over.map(({id}) => id.toString()));
			if (round < MAX_ROUNDS) continue;
		}
		const users = running.length > 0 ? await getUserRepository().listUsers(running.map(({id}) => id)) : [];
		return {
			total: listed.length - over.length,
			page: shown,
			pages,
			members: await Promise.all(
				running.map(async ({id, until}) => {
					const user = users.find((candidate) => candidate.id === id);
					return {
						user_id: id.toString(),
						user: user ? mapUserToPartialResponse(user) : null,
						until: until.toISOString(),
						removable: await canRemove(id),
					};
				}),
			),
		};
	}
}
