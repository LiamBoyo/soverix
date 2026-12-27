// SPDX-License-Identifier: AGPL-3.0-or-later

import {SoverixCaseErrorCodes} from '@fluxer/constants/src/SoverixCaseConstants';
import {FluxerError, type FluxerErrorStatus} from '@fluxer/errors/src/FluxerError';

/* The web client translates these by code. The English message is for API users. */

const define =
	(status: FluxerErrorStatus, code: string, message: string) =>
	(data?: Record<string, unknown>): FluxerError =>
		new FluxerError({status, code, message, data});

export const casesDisabledError = define(
	403,
	SoverixCaseErrorCodes.FEATURE_DISABLED,
	'The case log is turned off on this instance.',
);
export const casesNotEnabledError = define(
	403,
	SoverixCaseErrorCodes.NOT_ENABLED,
	'This community has not turned on its case log.',
);
export const caseUnknownError = define(404, SoverixCaseErrorCodes.UNKNOWN_CASE, 'There is no such case here.');
export const caseTargetForbiddenError = define(
	403,
	SoverixCaseErrorCodes.TARGET_FORBIDDEN,
	'You can only do this for members below you, and not for yourself.',
);
export const caseTargetInvalidError = define(
	400,
	SoverixCaseErrorCodes.TARGET_INVALID,
	'Bots and system accounts cannot be warned.',
);
export const caseNotVoidableError = define(
	400,
	SoverixCaseErrorCodes.NOT_VOIDABLE,
	'This entry only records what happened, so it cannot be voided.',
);
export const caseNotEditableError = define(400, SoverixCaseErrorCodes.NOT_EDITABLE, 'This entry has no text to edit.');
export const caseRoleInvalidError = define(
	400,
	SoverixCaseErrorCodes.ROLE_INVALID,
	'A role is not in this community. The @everyone role cannot get access.',
);
export const caseRoleForbiddenError = define(
	403,
	SoverixCaseErrorCodes.ROLE_FORBIDDEN,
	'You can only add or remove roles below your own.',
);
export const caseMessageUnavailableError = define(
	404,
	SoverixCaseErrorCodes.MESSAGE_UNAVAILABLE,
	'This message is not available, or it is not from this member.',
);
export const caseTextBlockedError = define(
	400,
	SoverixCaseErrorCodes.TEXT_BLOCKED,
	'The text contains a phrase or a link that is not allowed on this instance.',
);
export const caseRetentionForbiddenError = define(
	403,
	SoverixCaseErrorCodes.RETENTION_FORBIDDEN,
	'A shorter retention deletes cases. You need the access to void cases for that.',
);
