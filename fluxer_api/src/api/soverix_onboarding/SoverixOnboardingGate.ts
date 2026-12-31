// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, MessageID, UserID} from '@app/api/BrandedTypes';
import {soverixOnboardingCache} from '@app/api/soverix_onboarding/SoverixOnboardingCache';
import {rulesRequiredError} from '@app/api/soverix_onboarding/SoverixOnboardingErrors';
import {
	soverixOnboardingRepository as onboarding,
	type SoverixOnboardingMemberRow,
} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';
import type {GuildMemberResponse} from '@fluxer/schema/src/domains/guild/GuildMemberSchemas';

/*
 * Until a new member accepts the rules they can read, but not write, react or join voice. Called from upstream code.
 *
 * Inside the API such a member looks timed out until RULES_PENDING_UNTIL. So every check of upstream for a timeout
 * holds them back too, also the ones that come with later versions. The mark is only in the copy of the member that
 * belongs to the request: it is never stored or sent, and moderators see no timeout.
 */

const RULES_PENDING_UNTIL = '9999-12-31T23:59:59.999Z';

/** Members who are known to be free. Whoever is, stays so for the whole membership, so only that is remembered. */
const cleared = new Set<string>();
const CLEARED_MAX = 50_000;

/** Whoever joined before the rules were turned on is not asked. */
export const isSoverixRulesPendingIn = (row: SoverixOnboardingMemberRow | null, rulesSince: Date | null): boolean =>
	row !== null && rulesSince !== null && row.rules_accepted_at === null && row.created_at >= rulesSince;

/** `membership`: something that a later membership of the same user does not share, when it is known. */
export async function isSoverixRulesPending(guildId: GuildID, userId: UserID, membership?: string): Promise<boolean> {
	const rulesSince = soverixOnboardingCache.get(guildId)?.rulesSince ?? null;
	if (rulesSince === null) return false;
	const key = membership === undefined ? null : `${guildId}:${userId}:${membership}`;
	if (key !== null && cleared.has(key)) return false;
	const row = await onboarding.getMember(guildId, userId);
	const pending = isSoverixRulesPendingIn(row, rulesSince);
	if (key !== null && (row === null || row.rules_accepted_at !== null)) {
		if (cleared.size >= CLEARED_MAX) cleared.clear();
		cleared.add(key);
	}
	return pending;
}

export async function withSoverixRulesGate(
	guildId: GuildID,
	userId: UserID,
	member: GuildMemberResponse,
): Promise<GuildMemberResponse> {
	if (!(await isSoverixRulesPending(guildId, userId, member.joined_at))) return member;
	return {...member, communication_disabled_until: RULES_PENDING_UNTIL};
}

/** Before the check for a timeout, so that the member learns the real reason. */
export function assertSoverixRulesAccepted(member?: GuildMemberResponse | null): void {
	if (member?.communication_disabled_until === RULES_PENDING_UNTIL) throw rulesRequiredError();
}

/** For voice: without a token nobody gets into a channel. */
export async function assertSoverixVoiceAllowed(guildId: GuildID, userId: UserID): Promise<void> {
	if (await isSoverixRulesPending(guildId, userId)) throw rulesRequiredError();
}

/**
 * The shared communities that let somebody write to another person: not the ones whose rules they have not accepted.
 * Friends do not come here. A conversation that has messages goes on as before, whoever began it.
 */
export async function limitSoverixPendingDm<G extends {id: GuildID}>(
	guilds: Array<G>,
	userId: UserID,
	findConversation: () => Promise<{lastMessageId: MessageID | null} | null>,
): Promise<Array<G>> {
	const pending = await Promise.all(guilds.map(({id}) => isSoverixRulesPending(id, userId)));
	if (!pending.includes(true)) return guilds;
	const conversation = await findConversation();
	if (conversation !== null && conversation.lastMessageId !== null) return guilds;
	const open = guilds.filter((_guild, index) => !pending[index]);
	if (open.length === 0) throw rulesRequiredError({place: 'direct_message'});
	return open;
}
