// SPDX-License-Identifier: AGPL-3.0-or-later

import {instanceCollectsDateOfBirth} from '@app/api/instance/DateOfBirthCollectionCache';
import {DefaultUserOnly, LoginRequired} from '@app/api/middleware/AuthMiddleware';
import {RateLimitMiddleware, type RouteRateLimitConfig} from '@app/api/middleware/RateLimitMiddleware';
import type {HonoApp} from '@app/api/types/HonoEnv';
import type {SoverixBirthdayResponse} from '@fluxer/schema/src/domains/user/SoverixBirthdaySchemas';
import {ms} from 'itty-time';

const READ_LIMIT = {
	bucket: 'soverix:birthday:read',
	config: {limit: 30, windowMs: ms('10 seconds')},
} as RouteRateLimitConfig;

/*
 * The account settings show people their own date of birth here. It is not part of the user object on purpose: that one
 * goes to every session and into the client's storage. Saving is the upstream PUT /users/@me/date-of-birth, which takes
 * a date only once. No OpenAPI() metadata on purpose: openapi.json stays identical to upstream.
 */
export function SoverixBirthdayController(app: HonoApp) {
	app.get(
		'/users/@me/soverix-birthday',
		RateLimitMiddleware(READ_LIMIT),
		LoginRequired,
		DefaultUserOnly,
		async (ctx) => {
			const {dateOfBirth} = ctx.get('user');
			const state: SoverixBirthdayResponse = {
				date_of_birth: dateOfBirth,
				can_set: dateOfBirth === null && instanceCollectsDateOfBirth(),
			};
			ctx.header('Cache-Control', 'no-store');
			return ctx.json(state);
		},
	);
}
