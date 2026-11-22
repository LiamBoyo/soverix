// SPDX-License-Identifier: AGPL-3.0-or-later

const HTTP_PREFIX = 'http://';
const HTTPS_PREFIX = 'https://';
const APP_PROTOCOL_SCHEMES = ['soverix:', 'fluxer:'] as const;
const APP_PROTOCOL_PREFIXES = ['soverix://', 'fluxer://'] as const;

export function startsWithUrl(text: string): boolean {
    if (text.length < HTTPS_PREFIX.length) return false;
    if (text.startsWith(HTTP_PREFIX)) {
        const prefixEnd = 7;
        return !text.substring(0, prefixEnd).includes('"') && !text.substring(0, prefixEnd).includes("'");
    }
    if (text.startsWith(HTTPS_PREFIX)) {
        const prefixEnd = 8;
        return !text.substring(0, prefixEnd).includes('"') && !text.substring(0, prefixEnd).includes("'");
    }
    const appPrefix = APP_PROTOCOL_PREFIXES.find((prefix) => text.startsWith(prefix));
    if (appPrefix) {
        const prefixEnd = appPrefix.length;
        return !text.substring(0, prefixEnd).includes('"') && !text.substring(0, prefixEnd).includes("'");
    }
    const appScheme = APP_PROTOCOL_SCHEMES.find((scheme) => text.startsWith(scheme));
    if (appScheme) {
        const nextChar = text[appScheme.length] ?? '';
        return nextChar === '/' || /[A-Za-z0-9_-]/.test(nextChar);
    }
    return false;
}
