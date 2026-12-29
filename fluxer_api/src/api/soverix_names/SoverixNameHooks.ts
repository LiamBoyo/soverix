// SPDX-License-Identifier: AGPL-3.0-or-later

import {createUserID, type GuildID, type UserID} from '@app/api/BrandedTypes';
import {profileSubstringBlocklistCache} from '@app/api/middleware/ProfileSubstringBlocklistCache';
import {getGuildRepository, getUserRepository} from '@app/api/middleware/ServiceSingletons';
import type {User} from '@app/api/models/User';
import {isSoverixSender} from '@app/api/soverix_automation/SoverixAutomationSenderAccount';
import {isProfileSubstringExempt} from '@app/api/user/UserHelpers';
import {ContentBlockedError} from '@fluxer/errors/src/domains/content/ContentBlockedError';
import {InputValidationError} from '@fluxer/errors/src/domains/core/InputValidationError';

/*
 * The Profile Substring Blocklist of the Admin Panel for the names upstream does not check with it: webhooks, followed
 * channels and applications, and for the titles of a team on a home page. Who is exempt depends on the owner of the community or of the application, never on who
 * made the webhook. Names that are already saved keep working until somebody changes them.
 */

function isBanned(name: string): boolean {
	return profileSubstringBlocklistCache.containsBannedSubstring('global_name', name);
}

async function isStaff(userId: UserID | null | undefined): Promise<boolean> {
	const user = userId == null ? null : await getUserRepository().findUnique(userId);
	return user !== null && isProfileSubstringExempt(user);
}

async function isWebhookNameRefused(guildId: GuildID | null, name: string): Promise<boolean> {
	if (!isBanned(name)) return false;
	const guild = guildId === null ? null : await getGuildRepository().findUnique(guildId);
	return !(await isStaff(guild?.ownerId));
}

/** A new webhook, or a new name for one. Saving the other settings with the old name is fine. */
export async function assertSoverixWebhookNameAllowed(
	guildId: GuildID | null,
	name: string | null | undefined,
	currentName?: string | null,
): Promise<void> {
	if (!name || name === currentName) return;
	if (await isWebhookNameRefused(guildId, name)) throw new ContentBlockedError();
}

/**
 * The name that a service sends along with a message. A plain 400 that names the field, with no Retry-After: trying
 * again is pointless, and whoever set up the service can see what to change.
 */
export async function assertSoverixWebhookUsernameAllowed(
	guildId: GuildID | null,
	username: string | null | undefined,
): Promise<void> {
	if (!username || !(await isWebhookNameRefused(guildId, username))) return;
	throw InputValidationError.create(
		'username',
		'This name is reserved or not allowed here. Send another username, or leave it out to use the name of the webhook.',
	);
}

/** The title of a member in the team of a home page. The same rule as for the webhooks of the community. */
export const isSoverixTeamTitleRefused = async (guildId: GuildID, title: string): Promise<boolean> =>
	await isWebhookNameRefused(guildId, title);

/** For the webhook of a followed channel. The community that is followed counts, not the one that follows. */
export async function isSoverixFollowerNameAllowed(sourceOwnerId: string, name: string): Promise<boolean> {
	return !isBanned(name) || (await isStaff(createUserID(BigInt(sourceOwnerId))));
}

/** When neither the name of the community nor that of the channel can be used. Following must not fail on a name. */
export async function neutralSoverixFollowerName(userId: UserID): Promise<string> {
	const user = await getUserRepository().findUnique(userId);
	return user?.locale?.startsWith('hu') ? 'K\u00f6zlem\u00e9nyek' : 'Announcements';
}

/** The name of an application, and the username of its bot. */
export async function assertSoverixApplicationNamesAllowed(
	ownerId: UserID,
	names: ReadonlyArray<string | null | undefined>,
): Promise<void> {
	if (names.some((name) => name && isBanned(name)) && !(await isStaff(ownerId))) throw new ContentBlockedError();
}

/** Sovi may be called Sovi in a community too. The blocklist itself still applies to it. */
export async function isSoverixSenderNickname(user: User, nickname: string | null): Promise<boolean> {
	return (
		nickname !== null &&
		!profileSubstringBlocklistCache.containsListedSubstring('nickname', nickname) &&
		(await isSoverixSender(user))
	);
}
