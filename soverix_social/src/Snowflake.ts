// SPDX-License-Identifier: AGPL-3.0-or-later

/** Same layout as Fluxer snowflakes (packages/snowflake): 42-bit ms timestamp, 10-bit worker, 12-bit sequence. */
export const FLUXER_EPOCH = 1_420_070_400_000n;
const WORKER_ID_SHIFT = 12n;
const TIMESTAMP_SHIFT = 22n;
const MAX_SEQUENCE = 4095n;

export class SnowflakeGenerator {
	private readonly workerId: bigint;
	private lastTimestamp = -1n;
	private sequence = 0n;

	public constructor(
		workerId: number,
		private readonly now: () => number = Date.now,
	) {
		if (!Number.isInteger(workerId) || workerId < 0 || workerId > 1023) {
			throw new Error('Snowflake worker id must be between 0 and 1023');
		}
		this.workerId = BigInt(workerId);
	}

	public next(): string {
		let timestamp = BigInt(this.now());
		if (timestamp < this.lastTimestamp) {
			// Clock went backwards: keep issuing ids from the last timestamp so ordering holds.
			timestamp = this.lastTimestamp;
		}
		if (timestamp === this.lastTimestamp) {
			this.sequence = (this.sequence + 1n) & MAX_SEQUENCE;
			if (this.sequence === 0n) {
				timestamp = this.lastTimestamp + 1n;
			}
		} else {
			this.sequence = 0n;
		}
		this.lastTimestamp = timestamp;
		return (
			((timestamp - FLUXER_EPOCH) << TIMESTAMP_SHIFT) |
			(this.workerId << WORKER_ID_SHIFT) |
			this.sequence
		).toString();
	}
}

const SNOWFLAKE_PATTERN = /^[1-9][0-9]{0,19}$/u;
const MAX_SNOWFLAKE = (1n << 63n) - 1n;

export function isSnowflake(value: string): boolean {
	return SNOWFLAKE_PATTERN.test(value) && BigInt(value) <= MAX_SNOWFLAKE;
}
