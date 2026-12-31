// SPDX-License-Identifier: AGPL-3.0-or-later

import {SoverixOnboardingErrorCodes} from '@fluxer/constants/src/SoverixOnboardingConstants';
import {SOVERIX_HOME_COVER_MIN_WIDTH} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {FluxerError, type FluxerErrorStatus} from '@fluxer/errors/src/FluxerError';

/* The web client translates these by code. The English message is for API users and for old clients. */

const define =
	(status: FluxerErrorStatus, code: string, message: string) =>
	(data?: Record<string, unknown>): FluxerError =>
		new FluxerError({status, code, message, data});

export const onboardingDisabledError = define(
	403,
	SoverixOnboardingErrorCodes.FEATURE_DISABLED,
	'The onboarding of communities is turned off on this instance.',
);
export const onboardingNotAvailableError = define(
	404,
	SoverixOnboardingErrorCodes.NOT_AVAILABLE,
	'This community does not have this in its onboarding.',
);
export const rulesRequiredError = define(
	403,
	SoverixOnboardingErrorCodes.RULES_REQUIRED,
	'Accept the rules of this community first. If you do not see them, reload or update the app.',
);
export const rulesChangedError = define(
	409,
	SoverixOnboardingErrorCodes.RULES_CHANGED,
	'The rules have changed. Read them again before you accept them.',
);
export const rulesEmptyError = define(
	400,
	SoverixOnboardingErrorCodes.RULES_EMPTY,
	'Write at least one rule before turning the rules on.',
);
export const onboardingRoleUnavailableError = define(
	404,
	SoverixOnboardingErrorCodes.ROLE_UNAVAILABLE,
	'You cannot pick this role.',
);
export const onboardingRoleLimitError = define(
	400,
	SoverixOnboardingErrorCodes.ROLE_LIMIT,
	'You cannot pick more roles from this group.',
);
export const onboardingChannelUnavailableError = define(
	400,
	SoverixOnboardingErrorCodes.CHANNEL_UNAVAILABLE,
	'Choose a channel of this community that you can see.',
);
export const onboardingImageUnusableError = define(
	400,
	SoverixOnboardingErrorCodes.IMAGE_UNUSABLE,
	`Use a PNG, JPG, WebP or AVIF image up to 8 MB that is at least ${SOVERIX_HOME_COVER_MIN_WIDTH} pixels wide.`,
);
