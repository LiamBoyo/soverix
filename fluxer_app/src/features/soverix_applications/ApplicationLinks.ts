// SPDX-License-Identifier: AGPL-3.0-or-later

import {Routes} from '@app/app/Routes';
import Guilds from '@app/features/guild/state/Guilds';
import {isInternalChannelHost} from '@app/features/navigation/utils/DeepLinkUtils';
import {openApplication} from '@app/features/soverix_applications/ApplicationCommands';
import {openReviewPage} from '@app/features/soverix_applications/ReviewCommands';

/** For upstream code: what a link of a message about applications does inside the client. null: it is another link. */
export function getApplicationLinkAction(url: string): (() => void) | null {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	if (!isInternalChannelHost(parsed.host)) return null;
	const guildId = parsed.pathname.match(/\/(\d{1,20})(?:\/|$)/u)?.[1];
	if (!guildId) return null;
	if (parsed.pathname === Routes.apply(guildId)) return () => openApplication({guildId, invite: null});
	if (parsed.pathname === Routes.guildApplications(guildId) && Guilds.getGuild(guildId)) {
		return () => openReviewPage(guildId);
	}
	return null;
}
