// SPDX-License-Identifier: AGPL-3.0-or-later

import {PGlite, type Transaction} from '@electric-sql/pglite';
import type {Database, Queryable, SqlParam} from '../../src/db/Database.ts';

/** PGlite returns int8 as BigInt; production pg returns strings. Normalise to strings. */
function normaliseRow<T>(row: Record<string, unknown>): T {
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(row)) {
		out[key] = typeof value === 'bigint' ? value.toString() : value;
	}
	return out as T;
}

function wrap(target: PGlite | Transaction): Queryable {
	return {
		query: async <T extends object>(sql: string, params: ReadonlyArray<SqlParam> = []) => {
			const result = await target.query<Record<string, unknown>>(sql, params as Array<unknown>);
			return result.rows.map((row) => normaliseRow<T>(row));
		},
		exec: async (sql: string) => {
			await target.exec(sql);
		},
	};
}

export class PgliteDatabase implements Database {
	private readonly inner: Queryable;

	public constructor(private readonly pg: PGlite = new PGlite()) {
		this.inner = wrap(pg);
	}

	public query<T extends object>(sql: string, params?: ReadonlyArray<SqlParam>): Promise<Array<T>> {
		return this.inner.query<T>(sql, params);
	}

	public exec(sql: string): Promise<void> {
		return this.inner.exec(sql);
	}

	public async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
		return await this.pg.transaction(async (tx) => await fn(wrap(tx)));
	}

	public async close(): Promise<void> {
		await this.pg.close();
	}
}
