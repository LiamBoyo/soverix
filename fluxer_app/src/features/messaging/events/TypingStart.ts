// SPDX-License-Identifier: AGPL-3.0-or-later

import type {GatewayHandlerContext} from '@app/features/gateway/events/EventRouter';
import GuildMembers from '@app/features/member/state/GuildMembers';
import TypingStyles from '@app/features/soverix_typing_style/TypingStyles';
import RollingTypingStore from '@app/features/typing/rolling/RollingTypingStore';
import type {GuildMemberData} from '@fluxer/schema/src/domains/guild/GuildMemberSchemas';
import type {SoverixTypingStyle} from '@fluxer/schema/src/domains/user/SoverixTypingStyleSchemas';

interface TypingStartPayload {
	channel_id: string;
	user_id: string;
	timestamp: number;
	guild_id?: string;
	member?: GuildMemberData;
	soverix_typing_style?: SoverixTypingStyle | null;
}

export function handleTypingStart(data: TypingStartPayload, _context: GatewayHandlerContext): void {
	if (data.guild_id && data.member) {
		GuildMembers.hydrateIfMissing(data.guild_id, data.member);
	}
	TypingStyles.record(data.user_id, data.soverix_typing_style);
	RollingTypingStore.start(data.channel_id, data.user_id, 'gateway');
}
