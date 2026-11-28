// SPDX-License-Identifier: AGPL-3.0-or-later

/** Small bounded TTL cache; evicts in insertion order once full. */
export class TtlCache<V> {
	private readonly entries = new Map<string, {value: V; expiresAt: number}>();

	public constructor(
		private readonly ttlMs: number,
		private readonly maxEntries: number,
		private readonly now: () => number = Date.now,
	) {}

	public get(key: string): V | undefined {
		const entry = this.entries.get(key);
		if (entry === undefined) {
			return undefined;
		}
		if (entry.expiresAt <= this.now()) {
			this.entries.delete(key);
			return undefined;
		}
		return entry.value;
	}

	public set(key: string, value: V): void {
		if (this.ttlMs <= 0) {
			return;
		}
		this.entries.delete(key);
		while (this.entries.size >= this.maxEntries) {
			const oldest = this.entries.keys().next();
			if (oldest.done) {
				break;
			}
			this.entries.delete(oldest.value);
		}
		this.entries.set(key, {value, expiresAt: this.now() + this.ttlMs});
	}

	public delete(key: string): void {
		this.entries.delete(key);
	}
}
