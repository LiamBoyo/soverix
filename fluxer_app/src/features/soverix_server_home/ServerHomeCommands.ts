// SPDX-License-Identifier: AGPL-3.0-or-later

import {Routes} from '@app/app/Routes';
import Guilds from '@app/features/guild/state/Guilds';
import Invites from '@app/features/invite/state/Invites';
import GuildMembers from '@app/features/member/state/GuildMembers';
import * as NavigationCommands from '@app/features/navigation/commands/NavigationCommands';
import Navigation from '@app/features/navigation/state/Navigation';
import * as RouterUtils from '@app/features/navigation/utils/RouterUtils';
import SessionManager from '@app/features/platform/state/AuthSession';
import {openOnboardingAfterJoin} from '@app/features/soverix_onboarding/OnboardingCommands';
import ServerHomes from '@app/features/soverix_server_home/ServerHomes';
import MobileLayout from '@app/features/ui/state/MobileLayout';
import {isSoverixHomeFreshJoin, opensSoverixHomeOnJoin} from '@fluxer/constants/src/SoverixServerHomeRules';
import type {GuildEntryResult} from '@fluxer/schema/src/domains/user/AccountSchemas';
import {when} from 'mobx';

const ARRIVAL_TIMEOUT_MS = 15_000;
/** A new member does not wait longer than this for the page: the channel opens instead. */
const DECISION_TIMEOUT_MS = 3_000;

const openModal = async (guildId: string) => {
	const {openServerHomeModal} = await import('@app/features/soverix_server_home/ServerHomeModal');
	openServerHomeModal(guildId);
};

export function openServerHome(guildId: string, mode: 'push' | 'replace' = 'push'): void {
	if (MobileLayout.enabled) void openModal(guildId);
	else if (mode === 'replace') RouterUtils.replaceWith(Routes.guildHome(guildId));
	else RouterUtils.transitionTo(Routes.guildHome(guildId));
}

/** The communities that somebody joined since the client was opened, so that the page opens once for each join. */
const handledJoins = new Set<string>();
const joinKey = (guildId: string) => `${SessionManager.userId}:${guildId}`;

const withTimeout = <T>(promise: Promise<T>): Promise<T | null> =>
	Promise.race([promise, new Promise<null>((resolve) => setTimeout(resolve, DECISION_TIMEOUT_MS, null))]);

/**
 * Call it after somebody became a member, before the channel opens. When the community wants it, the onboarding or the
 * home page opens (true) and leads on to `channelId`. Otherwise (false) nothing happens and the caller opens the channel.
 */
export async function openServerHomeAfterJoin(
	guildId: string,
	channelId: string | null | undefined,
	mode: 'push' | 'replace' = 'push',
): Promise<boolean> {
	handledJoins.add(joinKey(guildId));
	return (
		(await openOnboardingAfterJoin(guildId, channelId, mode)) || (await openNewMemberHome(guildId, channelId, mode))
	);
}

/** The part of it that comes after the onboarding. */
export async function openNewMemberHome(
	guildId: string,
	channelId: string | null | undefined,
	mode: 'push' | 'replace' = 'push',
): Promise<boolean> {
	const home = await withTimeout(ServerHomes.ensureHome(guildId, 0)).catch(() => null);
	if (!opensSoverixHomeOnJoin(home)) return false;
	if (MobileLayout.enabled) {
		NavigationCommands.selectGuild(guildId, undefined, mode);
		// The dialog of the invite closes itself first: it takes away the topmost one.
		setTimeout(() => void openModal(guildId), 0);
	} else {
		openServerHome(guildId, mode);
	}
	ServerHomes.setContinueChannelId(guildId, channelId ?? null);
	return true;
}

/** Whether a member whom an invite brought here joined just now, by signing in on its page. */
export function hasJustJoinedGuild(guildId: string): boolean {
	const joinedAt = GuildMembers.getMember(guildId, SessionManager.userId)?.joinedAt.getTime();
	if (joinedAt === undefined || handledJoins.has(joinKey(guildId))) return false;
	return isSoverixHomeFreshJoin(joinedAt, performance.timeOrigin, Date.now());
}

/** The sign-up page only knows the invite, not where it leads. */
function findInviteChannelId(guildId: string): string | null {
	for (const {data} of Invites.inviteSlots.values()) {
		if (data && 'guild' in data && data.guild.id === guildId && data.channel) return data.channel.id;
	}
	return null;
}

const guildArrives = (guildId: string): Promise<boolean> =>
	when(() => Guilds.getGuild(guildId) != null && SessionManager.isConnected, {timeout: ARRIVAL_TIMEOUT_MS}).then(
		() => true,
		() => false,
	);

/** Opens the community that a new account entered with the invite of its sign-up. */
export async function openEnteredGuild({guild_id: guildId, mode}: GuildEntryResult): Promise<void> {
	const channelId = findInviteChannelId(guildId);
	if (!(await guildArrives(guildId))) return;
	if (mode === 'member' && (await openServerHomeAfterJoin(guildId, channelId))) return;
	NavigationCommands.selectChannel(guildId);
}

/** The same when the community opens already: its home page takes the place, unless the user went elsewhere. */
export async function openHomeOfEnteredGuild(entry: GuildEntryResult | null): Promise<void> {
	if (entry?.mode !== 'member') return;
	const channelId = findInviteChannelId(entry.guild_id);
	if (!(await guildArrives(entry.guild_id)) || Navigation.guildId !== entry.guild_id) return;
	await openServerHomeAfterJoin(entry.guild_id, channelId, 'replace');
}
