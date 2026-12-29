// SPDX-License-Identifier: AGPL-3.0-or-later

export interface SoverixBirthdayResponse {
	/** YYYY-MM-DD, or null when the account has none. */
	readonly date_of_birth: string | null;
	/** Whether the account may still give one. It can be given once. */
	readonly can_set: boolean;
}
