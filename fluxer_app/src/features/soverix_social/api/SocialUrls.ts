// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * URL rules of the Social client, free of imports so the Social service's tests can cover them
 * (soverix_social/test/ClientUrls.test.ts); fluxer_app has no unit test runner.
 *
 * The session token goes in the Authorization header, so it must never travel to another origin
 * in plain text: a different origin is only used over https. Same origin as the page needs no
 * absolute URL at all (web client). In the desktop app the page is `fluxer-app://app` and Social
 * lives on the instance's https origin.
 */

/** The first candidate that is the page's own origin ('') or an https origin; '' when none is. */
export function pickSocialOrigin(candidates: ReadonlyArray<string | null | undefined>, pageHref: string): string {
	let pageOrigin: string;
	try {
		pageOrigin = new URL(pageHref).origin;
	} catch {
		pageOrigin = 'null';
	}
	for (const candidate of candidates) {
		if (!candidate) continue;
		try {
			const url = new URL(candidate, pageHref);
			if (url.origin === pageOrigin && pageOrigin !== 'null') return '';
			if (url.protocol !== 'https:') continue;
			return url.origin;
		} catch {}
	}
	return '';
}

/**
 * Absolute base for API calls: the picked https origin, otherwise the page's own origin when the
 * page is served over http(s). `null` means there is no acceptable origin (the call must not be made).
 */
export function socialApiBase(socialOrigin: string, page: {protocol: string; origin: string}): string | null {
	if (socialOrigin) return socialOrigin;
	return page.protocol === 'https:' || page.protocol === 'http:' ? page.origin : null;
}

/**
 * Turns a service-relative path such as `/social/v1/media/1?exp=..` into a loadable URL. Only
 * https URLs and same-service paths are accepted; anything else resolves to '' (not loaded).
 */
export function resolveSocialPath(path: string, socialOrigin: string): string {
	if (/^https:\/\//iu.test(path)) return path;
	if (path.startsWith('/') && !path.startsWith('//') && !path.startsWith('/\\')) return `${socialOrigin}${path}`;
	return '';
}
