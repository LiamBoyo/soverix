// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SoverixProtectionErrorCodes as Codes,
	type SoverixProtectionRule,
} from '@fluxer/constants/src/SoverixProtectionConstants';
import {FluxerError, type FluxerErrorStatus} from '@fluxer/errors/src/FluxerError';
import type {SoverixWordFilterOutcome} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';

/* The web client translates these by code. The English message is for API users. */

const define =
	(status: FluxerErrorStatus, code: string, message: string) =>
	(data?: Record<string, unknown>): FluxerError =>
		new FluxerError({status, code, message, data});

const BLOCKED: Readonly<Record<SoverixProtectionRule, string>> = {
	flood: 'You are sending messages too quickly for this community.',
	repeat: 'You sent the same message too many times.',
	mentions: 'Your message mentions too many members or roles for this community.',
	invites: 'This community does not allow invites to other communities.',
	pages: 'Your message contains a link that this community does not allow.',
};

/** Tells the member which rule it was, and about a warning or a timeout. */
export class SoverixProtectionBlockedError extends FluxerError {
	constructor(rule: SoverixProtectionRule, outcome: SoverixWordFilterOutcome | null = null) {
		super({
			status: 403,
			code: Codes.BLOCKED,
			message: BLOCKED[rule],
			data: {
				rule,
				...(outcome && {
					warnings: outcome.warnings,
					warning_limit: outcome.warning_limit,
					timeout_minutes: outcome.timeout === 'applied' ? outcome.timeout_minutes : null,
				}),
			},
		});
	}
}

export const protectionDisabledError = define(
	403,
	Codes.FEATURE_DISABLED,
	'The message protection is turned off on this instance.',
);
export const protectionDomainInvalidError = define(
	400,
	Codes.DOMAIN_INVALID,
	'This is no site. Enter a domain like example.com.',
);
export const protectionPartnerInvalidError = define(
	400,
	Codes.PARTNER_INVALID,
	'This is no working invite link to another community.',
);
export const protectionTooManyError = define(400, Codes.TOO_MANY, 'There are too many entries in a list.');
