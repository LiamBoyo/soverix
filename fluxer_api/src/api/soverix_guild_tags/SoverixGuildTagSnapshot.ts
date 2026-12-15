// SPDX-License-Identifier: AGPL-3.0-or-later

import {isSoverixGuildTagBadge} from '@fluxer/constants/src/SoverixGuildTagConstants';
import type {SoverixGuildTagPartial} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';

/*
 * users.soverix_guild_tag holds the active tag as JSON text. The users and messages services (Rust) read the
 * same text: fluxer_common/rs/fluxer-common/src/soverix_guild_tag.rs.
 */

export function serializeSoverixGuildTag(tag: SoverixGuildTagPartial): string {
	return JSON.stringify({guild_id: tag.guild_id, tag: tag.tag, badge: tag.badge, color: tag.color});
}

export function parseSoverixGuildTag(stored: string | null | undefined): SoverixGuildTagPartial | null {
	if (!stored) return null;
	try {
		const value = JSON.parse(stored) as Partial<SoverixGuildTagPartial> | null;
		if (
			typeof value?.guild_id !== 'string' ||
			typeof value.tag !== 'string' ||
			typeof value.color !== 'number' ||
			!isSoverixGuildTagBadge(value.badge)
		) {
			return null;
		}
		return {guild_id: value.guild_id, tag: value.tag, badge: value.badge, color: value.color};
	} catch {
		return null;
	}
}
