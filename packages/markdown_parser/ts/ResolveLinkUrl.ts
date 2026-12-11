// SPDX-License-Identifier: AGPL-3.0-or-later

const HTTP_PROTOCOL = 'http:';
const HTTPS_PROTOCOL = 'https:';
const MAILTO_PROTOCOL = 'mailto:';
const TEL_PROTOCOL = 'tel:';
const SMS_PROTOCOL = 'sms:';
const APP_PROTOCOL_SCHEMES = ['soverix:', 'fluxer:'] as const;
const HTTP_PREFIX = 'http://';
const HTTPS_PREFIX = 'https://';
const APP_PROTOCOL_PREFIXES = ['soverix://', 'fluxer://'] as const;
const SPECIAL_PROTOCOLS = [MAILTO_PROTOCOL, TEL_PROTOCOL, SMS_PROTOCOL];
const PHONE_SEPARATOR_REGEX = /[\s\-()]/g;

function hasSpecialProtocol(url: string): boolean {
	return SPECIAL_PROTOCOLS.some((protocol) => url.startsWith(protocol));
}

function createUrlObject(url: string): URL | null {
	if (!url.includes('://')) return null;
	try {
		return new URL(url);
	} catch {
		return null;
	}
}

function trimTrailingSlashes(url: string): string {
	let end = url.length;
	while (end > 0 && url[end - 1] === '/') end--;
	return url.slice(0, end);
}

function normalizeUrl(url: string): string {
	if (hasSpecialProtocol(url)) return trimTrailingSlashes(url);
	return createUrlObject(url)?.toString() ?? url;
}

function normalizePhoneNumber(phoneNumber: string): string {
	return phoneNumber.replace(PHONE_SEPARATOR_REGEX, '');
}

function isValidUrl(url: string): boolean {
	if (hasSpecialProtocol(url)) return true;
	const protocol = createUrlObject(url)?.protocol;
	return (
		protocol === HTTP_PROTOCOL ||
		protocol === HTTPS_PROTOCOL ||
		protocol === MAILTO_PROTOCOL ||
		protocol === TEL_PROTOCOL ||
		protocol === SMS_PROTOCOL ||
		APP_PROTOCOL_SCHEMES.some((scheme) => protocol === scheme)
	);
}

function convertToAsciiUrl(url: string): string {
	if (hasSpecialProtocol(url) || APP_PROTOCOL_PREFIXES.some((prefix) => url.startsWith(prefix))) return url;
	const urlObj = createUrlObject(url);
	if (!urlObj) return url;
	urlObj.username = '';
	urlObj.password = '';
	return urlObj.toString();
}

function isAppSchemeChar(char: string): boolean {
	const code = char.charCodeAt(0);
	return (
		char === '/' ||
		char === '_' ||
		char === '-' ||
		(code >= 48 && code <= 57) ||
		(code >= 65 && code <= 90) ||
		(code >= 97 && code <= 122)
	);
}

function startsWithUrl(text: string): boolean {
	if (text.length < HTTPS_PREFIX.length) return false;
	if (
		text.startsWith(HTTP_PREFIX) ||
		text.startsWith(HTTPS_PREFIX) ||
		APP_PROTOCOL_PREFIXES.some((prefix) => text.startsWith(prefix))
	) {
		return true;
	}
	const appScheme = APP_PROTOCOL_SCHEMES.find((scheme) => text.startsWith(scheme));
	return appScheme !== undefined && isAppSchemeChar(text[appScheme.length] ?? '');
}

function pointsElsewhere(linkText: string, url: string): boolean {
	try {
		const target = new URL(normalizeUrl(url));
		const shown = new URL(linkText.trim());
		return !(
			target.origin === shown.origin &&
			target.pathname === shown.pathname &&
			target.search === shown.search &&
			target.hash === shown.hash
		);
	} catch {
		return true;
	}
}

export function isBareLink(linkText: string, url: string): boolean {
	return url.toLowerCase() === `${HTTPS_PREFIX}${linkText}`.toLowerCase();
}

export function resolveLinkUrl(rawUrl: string, linkText: string): string | null {
	try {
		const normalizedUrl = normalizeUrl(rawUrl);
		if (
			!isValidUrl(normalizedUrl) ||
			(rawUrl.startsWith('/') && !rawUrl.startsWith('//')) ||
			(startsWithUrl(linkText.trim()) && pointsElsewhere(linkText, rawUrl))
		) {
			return null;
		}
		if (normalizedUrl.startsWith(TEL_PROTOCOL) || normalizedUrl.startsWith(SMS_PROTOCOL)) {
			const separator = normalizedUrl.indexOf(':') + 1;
			const phoneNumber = normalizedUrl.substring(separator);
			return phoneNumber.startsWith('+')
				? normalizedUrl.substring(0, separator) + normalizePhoneNumber(phoneNumber)
				: normalizedUrl;
		}
		return convertToAsciiUrl(normalizedUrl);
	} catch {
		return null;
	}
}
