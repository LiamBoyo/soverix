// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SOVERIX_AUTO_ROLE_MAX_DELAY_MINUTES,
	SOVERIX_AUTO_ROLE_MAX_ROLES,
	type SoverixAutoRoleProblemCode,
} from '@fluxer/constants/src/SoverixAutoRoleConstants';
import {SnowflakeType} from '@fluxer/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

export const SoverixAutoRoleUpdateRequest = z.object({
	enabled: z.boolean(),
	role_ids: z.array(SnowflakeType).max(SOVERIX_AUTO_ROLE_MAX_ROLES),
	/** Counted from the moment of joining. */
	delay_minutes: z.number().int().min(0).max(SOVERIX_AUTO_ROLE_MAX_DELAY_MINUTES),
	/** A self-assignable role: whoever picked it has accepted the rules. */
	accept_role_id: SnowflakeType.nullable(),
	/** The rules of the onboarding have to be accepted. Missing: it stays as it is. */
	accept_rules: z.boolean().optional(),
});
export type SoverixAutoRoleUpdateRequest = z.infer<typeof SoverixAutoRoleUpdateRequest>;
export type SoverixAutoRoleUpdateBody = z.input<typeof SoverixAutoRoleUpdateRequest>;

export interface SoverixAutoRoleSettings {
	enabled: boolean;
	role_ids: Array<string>;
	delay_minutes: number;
	accept_role_id: string | null;
	accept_rules: boolean;
}

export interface SoverixAutoRoleProblem {
	code: SoverixAutoRoleProblemCode;
	role_id: string;
}

export interface SoverixAutoRoleResponse extends SoverixAutoRoleSettings {
	/** About the saved settings. While there is one, nobody gets a role. */
	problems: Array<SoverixAutoRoleProblem>;
	/** Whether the onboarding has rules to accept. While `accept_rules` is on without them, nobody gets a role. */
	rules_available: boolean;
	/** Whether self-assignable roles are turned on for the instance. */
	accept_available: boolean;
	/** Roles that can be the accept role. */
	accept_role_options: Array<string>;
}
