// SPDX-License-Identifier: AGPL-3.0-or-later

import pg from 'pg';

export type SqlParam = string | number | boolean | null | Date | ReadonlyArray<string>;

/**
 * Minimal query surface shared by the production pg pool and the PGlite test database.
 * Every `bigint` column is returned as a decimal string by both implementations.
 */
export interface Queryable {
	query<T extends object = Record<string, unknown>>(sql: string, params?: ReadonlyArray<SqlParam>): Promise<Array<T>>;
	/** Runs one or more parameterless statements (used by migrations). */
	exec(sql: string): Promise<void>;
}

export interface Database extends Queryable {
	transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
	close(): Promise<void>;
}

export class PgDatabase implements Database {
	private readonly pool: pg.Pool;

	public constructor(connectionString: string) {
		this.pool = new pg.Pool({connectionString, max: 10});
	}

	public async query<T extends object>(sql: string, params: ReadonlyArray<SqlParam> = []): Promise<Array<T>> {
		const result = await this.pool.query(sql, params as Array<unknown>);
		return result.rows as Array<T>;
	}

	public async exec(sql: string): Promise<void> {
		await this.pool.query(sql);
	}

	public async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
		const client = await this.pool.connect();
		try {
			await client.query('BEGIN');
			const tx: Queryable = {
				query: async <R extends object>(sql: string, params: ReadonlyArray<SqlParam> = []) =>
					(await client.query(sql, params as Array<unknown>)).rows as Array<R>,
				exec: async (sql: string) => {
					await client.query(sql);
				},
			};
			const result = await fn(tx);
			await client.query('COMMIT');
			return result;
		} catch (error) {
			await client.query('ROLLBACK').catch(() => undefined);
			throw error;
		} finally {
			client.release();
		}
	}

	public async close(): Promise<void> {
		await this.pool.end();
	}
}
