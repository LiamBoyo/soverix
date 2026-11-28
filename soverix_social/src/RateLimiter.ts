// SPDX-License-Identifier: AGPL-3.0-or-later

import type {RateLimitRule} from './Config.ts';
import {Errors} from './Errors.ts';

export type RateLimitAction = 'post' | 'comment' | 'like' | 'upload';

/**
 * Per-user fixed-window counters kept in memory. Good enough for one Social instance;
 * counters reset on restart. Move to Valkey if Social ever runs more than one replica.
 */
export class RateLimiter {
	private readonly windows = new Map<string, {startedAt: number; count: number}>();

	public constructor(
		private readonly rules: Readonly<Record<RateLimitAction, RateLimitRule>>,
		private readonly now: () => number = Date.now,
	) {}

	public consume(action: RateLimitAction, userId: string): void {
		const rule = this.rules[action];
		const key = `${action}:${userId}`;
		const now = this.now();
		const current = this.windows.get(key);
		if (current === undefined || now - current.startedAt >= rule.windowMs) {
			this.windows.set(key, {startedAt: now, count: 1});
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
