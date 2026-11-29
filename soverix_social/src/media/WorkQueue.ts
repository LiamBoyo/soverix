// SPDX-License-Identifier: AGPL-3.0-or-later

import {Errors} from '../Errors.ts';

/**
 * Runs at most `maxActive` jobs at once and lets at most `maxWaiting` more wait. Beyond that a job
 * is refused right away (503 MEDIA_BUSY) instead of piling up decoded images in memory.
 */
export class WorkQueue {
	private active = 0;
	private readonly waiting: Array<() => void> = [];

	public constructor(
		private readonly maxActive: number,
		private readonly maxWaiting: number,
	) {}

	public get activeCount(): number {
		return this.active;
	}

	public get waitingCount(): number {
		return this.waiting.length;
	}

	public async run<T>(job: () => Promise<T>): Promise<T> {
		if (this.active >= this.maxActive) {
			if (this.waiting.length >= this.maxWaiting) {
				throw Errors.mediaBusy();
			}
			// The finishing job hands its slot over directly, so `active` never drops in between.
			await new Promise<void>((resolve) => this.waiting.push(resolve));
		} else {
			this.active += 1;
		}
		try {
			return await job();
		} finally {
			const next = this.waiting.shift();
			if (next === undefined) {
				this.active -= 1;
			} else {
				next();
			}
		}
	}
}
