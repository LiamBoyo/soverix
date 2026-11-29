// SPDX-License-Identifier: AGPL-3.0-or-later

import {isIP} from 'node:net';
import type {RateLimitRule} from './Config.ts';
import {Errors} from './Errors.ts';

/** Per-user actions are keyed by user id, `ip_request` and `auth_lookup` by {@link clientIpKey}. */
export type RateLimitAction =
	| 'post'
	| 'comment'
	| 'like'
	| 'upload'
	| 'edit'
	| 'vote'
	| 'report'
	| 'moderation'
	| 'ip_request'
	| 'auth_lookup';

/**
 * Fixed-window counters kept in memory. Good enough for one Social instance; counters reset
 * on restart. Move to Valkey if Social ever runs more than one replica.
 */
export class RateLimiter {
	private readonly windows = new Map<string, {startedAt: number; count: number}>();

	public constructor(
		private readonly rules: Readonly<Record<RateLimitAction, RateLimitRule>>,
		private readonly now: () => number = Date.now,
	) {}

	public consume(action: RateLimitAction, key: string): void {
		const rule = this.rules[action];
		const windowKey = `${action}:${key}`;
		const now = this.now();
		const current = this.windows.get(windowKey);
		if (current === undefined || now - current.startedAt >= rule.windowMs) {
			this.windows.set(windowKey, {startedAt: now, count: 1});
			this.prune(now);
			return;
		}
		if (current.count >= rule.limit) {
			throw Errors.rateLimited(Math.max(1, Math.ceil((current.startedAt + rule.windowMs - now) / 1000)));
		}
		current.count += 1;
	}

	private prune(now: number): void {
		if (this.windows.size < 100_000) {
			return;
		}
		const longest = Math.max(...Object.values(this.rules).map((rule) => rule.windowMs));
		for (const [key, window] of this.windows) {
			if (now - window.startedAt >= longest) {
				this.windows.delete(key);
			}
		}
	}
}

/** Shared bucket for requests whose client IP header is missing or not an IP address. */
export const UNKNOWN_CLIENT_IP_KEY = 'ip:unknown';

/**
 * Rate-limit key for the client IP header the edge sends (SOCIAL_CLIENT_IP_HEADER).
 * Cf-Connecting-Ip holds one address; for an X-Forwarded-For style list the first entry is the client.
 * IPv6 clients usually own a whole /64, so they are limited per /64 rather than per address.
 * Anything that is not an IP address shares one bucket, so garbage values cannot mint fresh buckets.
 */
export function clientIpKey(header: string | undefined): string {
	let candidate = (header ?? '').split(',')[0]?.trim() ?? '';
	if (candidate.startsWith('[') && candidate.includes(']')) {
		candidate = candidate.slice(1, candidate.indexOf(']'));
	}
	const zone = candidate.indexOf('%');
	if (zone !== -1) {
		candidate = candidate.slice(0, zone);
	}
	switch (isIP(candidate)) {
		case 4:
			return `ip4:${candidate}`;
		case 6: {
			const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/iu.exec(candidate);
			if (mapped !== null && isIP(mapped[1]) === 4) {
				return `ip4:${mapped[1]}`;
			}
			return `ip6:${ipv6Prefix64(candidate)}`;
		}
		default:
			return UNKNOWN_CLIENT_IP_KEY;
	}
}

/** The first four hextets of a valid IPv6 address, expanded and lower-case. */
function ipv6Prefix64(address: string): string {
	let text = address.toLowerCase();
	// An embedded IPv4 tail (e.g. 64:ff9b::1.2.3.4) only affects the last 32 bits.
	const v4 = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/u.exec(text);
	if (v4 !== null) {
		const [a, b, c, d] = v4.slice(1).map(Number);
		text = `${text.slice(0, v4.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
	}
	const [head, tail] = text.includes('::') ? text.split('::') : [text, null];
	const headParts = head.length > 0 ? head.split(':') : [];
	const tailParts = tail === null || tail.length === 0 ? [] : tail.split(':');
	const missing = 8 - headParts.length - tailParts.length;
	const groups = tail === null ? headParts : [...headParts, ...Array<string>(missing).fill('0'), ...tailParts];
	return groups
		.slice(0, 4)
		.map((group) => Number.parseInt(group, 16).toString(16))
		.join(':');
}
