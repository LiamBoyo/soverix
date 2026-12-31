// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {getKVClient} from '@app/api/middleware/ServiceRegistry';
import {seconds} from 'itty-time';

/*
 * A join that was refused because the community wants an application. Some callers swallow the error (signing in or
 * signing up with an invite), and an old client cannot show the form at all. The client asks for the offers when it
 * starts. An offer is also the right to see the form: whoever got this far could have joined.
 */

const TTL_SECONDS = seconds('7 days');
const keyOf = (userId: UserID) => `svx:app:offers:${userId}`;

export interface SoverixStoredOffer {
	/** null: they came without one, by the discovery or a visit. */
	invite: string | null;
	source: number;
	at: number;
	/** The form has been opened since, so the client does not open it by itself any more. */
	seen: boolean;
}

export async function saveSoverixOffer(userId: UserID, guildId: GuildID, offer: SoverixStoredOffer): Promise<void> {
	const kv = getKVClient();
	await kv.hset(keyOf(userId), guildId.toString(), JSON.stringify(offer));
	await kv.expire(keyOf(userId), TTL_SECONDS);
}

export async function listSoverixOffers(userId: UserID): Promise<Map<string, SoverixStoredOffer>> {
	const oldest = Date.now() - TTL_SECONDS * 1000;
	const stored = Object.entries(await getKVClient().hgetall(keyOf(userId)));
	return new Map(
		stored
			.map(([guildId, offer]) => [guildId, JSON.parse(offer) as SoverixStoredOffer] as const)
			// Every new offer keeps the older ones alive.
			.filter(([, {at}]) => at > oldest),
	);
}

export async function getSoverixOffer(userId: UserID, guildId: GuildID): Promise<SoverixStoredOffer | null> {
	return (await listSoverixOffers(userId)).get(guildId.toString()) ?? null;
}

export async function dropSoverixOffer(userId: UserID, guildId: GuildID): Promise<void> {
	await getKVClient().hdel(keyOf(userId), guildId.toString());
}
