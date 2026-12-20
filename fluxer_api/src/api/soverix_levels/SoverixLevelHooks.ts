// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID} from '@app/api/BrandedTypes';
import {Logger} from '@app/api/Logger';
import type {SoverixLevelMessageInput} from '@app/api/soverix_levels/SoverixLevelEvents';

/*
 * Called from upstream code (MessageSendService, GuildRepository, GuildMemberOperationsService). Keep the imports
 * light, like SoverixGuildTagHooks: the service is loaded on first use, so no import cycle reaches the repositories.
 * Neither hook ever fails or delays its caller.
 */

const pending = new Set<Promise<unknown>>();

/** Tests: waits until every message counted so far is done. */
export async function settleSoverixLevelHooks(): Promise<void> {
	while (pending.size > 0) await Promise.allSettled([...pending]);
}

/** After a user message was created and dispatched. */
export function onSoverixLevelMessage(input: SoverixLevelMessageInput): void {
	const work = import('@app/api/soverix_levels/SoverixLevelEvents')
		.then(({countSoverixLevelMessage}) => countSoverixLevelMessage(input))
		.catch((error) => {
			Logger.warn(
				{error, userId: input.user.id.toString(), messageId: input.message.id.toString()},
				'Soverix LevelUP could not count a message',
			);
		})
		.finally(() => pending.delete(work));
	pending.add(work);
}

/** A member joined or left a guild: its stored member count is recounted when next needed. */
export async function onSoverixLevelGuildMembersChanged(guildId: GuildID): Promise<void> {
	try {
		const {resetSoverixGuildHumans} = await import('@app/api/soverix_levels/SoverixLevelService');
		await resetSoverixGuildHumans(guildId);
	} catch (error) {
		Logger.warn({error, guildId: guildId.toString()}, 'Could not reset the Soverix level member count');
	}
}
