// SPDX-License-Identifier: AGPL-3.0-or-later

import {SoverixAutoRoleErrorCodes} from '@fluxer/constants/src/SoverixAutoRoleConstants';
import {FluxerError, type FluxerErrorStatus} from '@fluxer/errors/src/FluxerError';

/* The web client translates these by code. The English message is for API users. */

const define =
	(status: FluxerErrorStatus, code: string, message: string) =>
	(data?: Record<string, unknown>): FluxerError =>
		new FluxerError({status, code, message, data});

export const autoRoleDisabledError = define(
	403,
	SoverixAutoRoleErrorCodes.FEATURE_DISABLED,
	'Automatic roles are turned off on this instance.',
);
export const autoRoleIncompleteError = define(
	400,
	SoverixAutoRoleErrorCodes.INCOMPLETE,
	'Choose at least one role before turning this on.',
);
export const autoRoleUnavailableError = define(
	400,
	SoverixAutoRoleErrorCodes.ROLE_UNAVAILABLE,
	'This role does not exist, or members cannot be given it.',
);
export const autoRoleDangerousError = define(
	400,
	SoverixAutoRoleErrorCodes.ROLE_DANGEROUS,
	'A role with moderation or management permissions cannot be given automatically.',
);
export const autoRoleForbiddenError = define(
	403,
	SoverixAutoRoleErrorCodes.ROLE_FORBIDDEN,
	'You can only choose roles below your highest role.',
);
export const autoRoleAcceptDisabledError = define(
	400,
	SoverixAutoRoleErrorCodes.ACCEPT_DISABLED,
	'Self-assignable roles are turned off on this instance, so members cannot accept the rules with a role.',
);
export const autoRoleAcceptUnavailableError = define(
	400,
	SoverixAutoRoleErrorCodes.ACCEPT_UNAVAILABLE,
	'The accept role must be a self-assignable role of this community, and not one of the automatic roles.',
);
