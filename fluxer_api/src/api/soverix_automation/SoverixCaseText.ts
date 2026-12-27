// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GuildID, UserID} from '@app/api/BrandedTypes';
import {contentModerationService} from '@app/api/infrastructure/ContentModerationService';
import {caseTextBlockedError} from '@app/api/soverix_automation/SoverixCaseErrors';

/** The instance rules for what people write. The member reads the reason in a message of Soverix. */
export function assertSoverixCaseText({guildId, userId}: {guildId: GuildID; userId: UserID}, text: string): void {
	try {
		contentModerationService.scanText(text, {
			userId,
			guildId,
			channelId: null,
			messageId: null,
			surface: 'message_content',
		});
	} catch {
		throw caseTextBlockedError();
	}
}
