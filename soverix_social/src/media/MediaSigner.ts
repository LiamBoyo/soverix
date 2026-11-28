// SPDX-License-Identifier: AGPL-3.0-or-later

import {createHmac, timingSafeEqual} from 'node:crypto';

/**
 * `<img>` tags cannot send an Authorization header, so media is served through short-lived
 * HMAC-signed URLs. A URL is only handed out to viewers who passed `canView` for the post.
 *
 * Expiry is rounded up to a window boundary so the same viewer gets the same URL across
 * polls within a window, which keeps browser caching useful. A URL lives between
 * `ttlSeconds` and `2 * ttlSeconds`.
 */
export class MediaSigner {
	public constructor(
		private readonly secret: string,
		private readonly ttlSeconds: number,
		private readonly now: () => number = Date.now,
	) {}

	public sign(mediaId: string): {exp: number; sig: string} {
		const nowSeconds = Math.floor(this.now() / 1000);
		const exp = (Math.floor(nowSeconds / this.ttlSeconds) + 2) * this.ttlSeconds;
		return {exp, sig: this.signature(mediaId, exp)};
	}

	public path(mediaId: string): string {
		const {exp, sig} = this.sign(mediaId);
		return `/social/v1/media/${mediaId}?exp=${exp}&sig=${sig}`;
	}

	public verify(
		mediaId: string,
		exp: string | undefined,
		sig: string | undefined,
	): {ok: true; exp: number} | {ok: false} {
		if (exp === undefined || sig === undefined || !/^\d{1,12}$/u.test(exp)) {
			return {ok: false};
		}
		const expNumber = Number(exp);
		if (expNumber * 1000 <= this.now()) {
			return {ok: false};
		}
		const expected = Buffer.from(this.signature(mediaId, expNumber));
		const given = Buffer.from(sig);
		if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
			return {ok: false};
		}
		return {ok: true, exp: expNumber};
	}

	private signature(mediaId: string, exp: number): string {
		return createHmac('sha256', this.secret).update(`media:${mediaId}:${exp}`).digest('base64url');
	}
}
