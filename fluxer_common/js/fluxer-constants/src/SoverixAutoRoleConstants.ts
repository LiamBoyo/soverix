// SPDX-License-Identifier: AGPL-3.0-or-later

import {ElevatedPermissions, Permissions} from '@fluxer/constants/src/ChannelConstants';
import {ThreadPermissionFlags} from '@fluxer/constants/src/ThreadPermissionUtils';

/** Soverix automatic roles (Automation). Shared by the API and the web client. */

export const SOVERIX_AUTO_ROLE_MAX_ROLES = 5;
export const SOVERIX_AUTO_ROLE_MAX_DELAY_MINUTES = 30 * 24 * 60;

/** Nobody gets one of these without a decision of a person. */
const DANGEROUS_PERMISSIONS =
	ElevatedPermissions |
	ThreadPermissionFlags.MANAGE_THREADS |
	Permissions.MENTION_EVERYONE |
	Permissions.VIEW_AUDIT_LOG |
	Permissions.MUTE_MEMBERS |
	Permissions.DEAFEN_MEMBERS |
	Permissions.MOVE_MEMBERS |
	Permissions.MANAGE_NICKNAMES |
	Permissions.MODERATE_STAGE;

export const isSoverixAutoRoleDangerous = (permissions: bigint) => (permissions & DANGEROUS_PERMISSIONS) !== 0n;

/** While there is one, nobody gets a role. The waiting members keep their turn. */
export const SOVERIX_AUTO_ROLE_PROBLEMS = [
	'role_missing',
	'role_managed',
	'role_dangerous',
	/** Self-assignable roles are turned off on the instance. */
	'accept_disabled',
	'accept_missing',
	'accept_not_self_assignable',
] as const;
export type SoverixAutoRoleProblemCode = (typeof SOVERIX_AUTO_ROLE_PROBLEMS)[number];

/** Audit log change keys (action GUILD_UPDATE). */
export const SOVERIX_AUTO_ROLE_AUDIT_KEYS = {
	enabled: 'soverix_auto_role_enabled',
	role_ids: 'soverix_auto_role_role_ids',
	delay_minutes: 'soverix_auto_role_delay_minutes',
	accept_role_id: 'soverix_auto_role_accept_role_id',
	accept_rules: 'soverix_auto_role_accept_rules',
} as const;

export const SoverixAutoRoleErrorCodes = {
	FEATURE_DISABLED: 'SOVERIX_AUTO_ROLE_DISABLED',
	INCOMPLETE: 'SOVERIX_AUTO_ROLE_INCOMPLETE',
	ROLE_UNAVAILABLE: 'SOVERIX_AUTO_ROLE_ROLE_UNAVAILABLE',
	ROLE_DANGEROUS: 'SOVERIX_AUTO_ROLE_ROLE_DANGEROUS',
	ROLE_FORBIDDEN: 'SOVERIX_AUTO_ROLE_ROLE_FORBIDDEN',
	ACCEPT_DISABLED: 'SOVERIX_AUTO_ROLE_ACCEPT_DISABLED',
	ACCEPT_UNAVAILABLE: 'SOVERIX_AUTO_ROLE_ACCEPT_UNAVAILABLE',
} as const;
