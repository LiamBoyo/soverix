// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * What an unhandled error looks like in the log. Database errors carry values in `detail`, `where`
 * and sometimes the message itself ('invalid input syntax for type bigint: "…"'), so for those only
 * the SQLSTATE and the schema names are kept; the stack keeps the code path without the message.
 */
export function errorForLog(error: unknown): Record<string, unknown> {
	if (!(error instanceof Error)) {
		return {error: typeof error === 'string' ? error : 'non-error thrown'};
	}
	const fields = error as Error & Record<string, unknown>;
	const code = fields.code;
	const isDatabase =
		typeof code === 'string' && /^[0-9A-Z]{5}$/u.test(code) && ('severity' in fields || 'routine' in fields);
	if (!isDatabase) {
		return {error: error.stack ?? `${error.name}: ${error.message}`};
	}
	const frames = (error.stack ?? '').split('\n').slice(1).join('\n');
	const pick = (key: string) => (typeof fields[key] === 'string' ? (fields[key] as string) : undefined);
	return {
		error: `database error ${code}${frames ? `\n${frames}` : ''}`,
		db_code: code,
		db_table: pick('table'),
		db_column: pick('column'),
		db_constraint: pick('constraint'),
		db_routine: pick('routine'),
	};
}
