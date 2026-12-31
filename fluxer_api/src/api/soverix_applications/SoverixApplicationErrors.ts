// SPDX-License-Identifier: AGPL-3.0-or-later

import {SoverixApplicationErrorCodes as Codes} from '@fluxer/constants/src/SoverixApplicationConstants';
import {FluxerError, type FluxerErrorStatus} from '@fluxer/errors/src/FluxerError';

/*
 * The web client translates these by code. The English message is for API users. The two that stop a join are written
 * again for clients that do not know them, see SoverixApplicationOldClients.
 */

const define =
	(status: FluxerErrorStatus, code: string, message: string) =>
	(data?: Record<string, unknown>): FluxerError =>
		new FluxerError({status, code, message, data});

export const applicationsDisabledError = define(
	403,
	Codes.FEATURE_DISABLED,
	'Joining by application is turned off on this instance.',
);
export const applicationRequiredError = define(
	403,
	Codes.REQUIRED,
	'You have to apply before you can join this community.',
);
export const applicationsPausedError = define(
	403,
	Codes.PAUSED,
	'You can only join this community with an application, and it does not take any at the moment. Try again later.',
);
export const applicationFormUnavailableError = define(
	404,
	Codes.FORM_UNAVAILABLE,
	'There is no application form for you here. Use an invite that is still valid.',
);
export const applicationFormChangedError = define(
	409,
	Codes.FORM_CHANGED,
	'The questions or the rules have changed. Look at them again before you send the application.',
);
export const applicationRulesNotAcceptedError = define(
	400,
	Codes.RULES_NOT_ACCEPTED,
	'Accept the rules of the community before you send the application.',
);
export const applicationAnswerInvalidError = define(400, Codes.ANSWER_INVALID, 'One of the answers is not valid.');
export const applicationAlreadyOpenError = define(
	409,
	Codes.ALREADY_OPEN,
	'You already have an application in this community.',
);
export const applicationTooManyOpenError = define(
	400,
	Codes.TOO_MANY_OPEN,
	'You have too many open applications. Wait for an answer or withdraw one.',
);
export const applicationTooEarlyError = define(400, Codes.TOO_EARLY, 'You cannot apply here again yet.');
export const applicationUnknownError = define(404, Codes.UNKNOWN, 'This application does not exist any more.');
export const applicationAlreadyDecidedError = define(
	409,
	Codes.ALREADY_DECIDED,
	'This application is not open any more.',
);
export const applicantBannedError = define(
	409,
	Codes.APPLICANT_BANNED,
	'The applicant has been banned from the community since. Unban them first, or reject the application.',
);
export const applicantGoneError = define(
	409,
	Codes.APPLICANT_GONE,
	'The applicant has deleted their account, or it is disabled. They cannot become a member.',
);
export const applicationQuestionsEmptyError = define(
	400,
	Codes.QUESTIONS_EMPTY,
	'Write at least one question before turning the applications on.',
);
export const applicationOpenLeftError = define(
	409,
	Codes.OPEN_LEFT,
	'There are open applications. Choose what happens to them.',
);
export const applicationSingleCommunityError = define(
	400,
	Codes.SINGLE_COMMUNITY,
	'Every account of this instance joins this community, so it cannot ask for applications.',
);
export const applicationReviewerInvalidError = define(
	400,
	Codes.REVIEWER_INVALID,
	'Reviewers have to be roles or members of this community.',
);
export const applicationChannelUnavailableError = define(
	400,
	Codes.CHANNEL_UNAVAILABLE,
	'Choose a text channel of this community that you can see.',
);
