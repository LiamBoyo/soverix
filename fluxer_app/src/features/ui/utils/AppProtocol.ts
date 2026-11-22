// SPDX-License-Identifier: AGPL-3.0-or-later

const APP_PROTOCOL = 'soverix';
const LEGACY_APP_PROTOCOL_SCHEME = 'fluxer:';
export const APP_PROTOCOL_SCHEME = `${APP_PROTOCOL}:`;
export const APP_PROTOCOL_PREFIX = `${APP_PROTOCOL}://`;

export function isSupportedAppProtocolScheme(protocol: string): boolean {
        const normalized = protocol.toLowerCase();
        return normalized === APP_PROTOCOL_SCHEME || normalized === LEGACY_APP_PROTOCOL_SCHEME;
}

export function buildAppProtocolUrl(path: string): string {
	const cleaned = path.startsWith('/') ? path : `/${path.replace(/^\/+/, '')}`;
	return `${APP_PROTOCOL_SCHEME}${cleaned}`;
}

export function isAppProtocolUrl(url: string): boolean {
	if (url.length <= APP_PROTOCOL_SCHEME.length) return false;
	try {
		const protocol = new URL(url).protocol.toLowerCase();
                return isSupportedAppProtocolScheme(protocol);
	} catch {
		const normalized = url.toLowerCase();
                return normalized.startsWith(APP_PROTOCOL_SCHEME) ||
                    normalized.startsWith(LEGACY_APP_PROTOCOL_SCHEME);
	}
}
