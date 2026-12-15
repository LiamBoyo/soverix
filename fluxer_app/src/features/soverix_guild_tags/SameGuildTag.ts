// SPDX-License-Identifier: AGPL-3.0-or-later

import type {SoverixGuildTagPartial} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';

/** Compares by field: the gateway and the API send the keys in a different order. */
export function sameGuildTag(a: SoverixGuildTagPartial | null, b: SoverixGuildTagPartial | null): boolean {
	return a?.guild_id === b?.guild_id && a?.tag === b?.tag && a?.badge === b?.badge && a?.color === b?.color;
}
