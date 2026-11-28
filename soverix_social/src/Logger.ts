// SPDX-License-Identifier: AGPL-3.0-or-later

export interface Logger {
	info(message: string, fields?: Record<string, unknown>): void;
	warn(message: string, fields?: Record<string, unknown>): void;
	error(message: string, fields?: Record<string, unknown>): void;
}

/** One JSON object per line on stdout, which is what `docker logs` collects. */
export const jsonLogger: Logger = {
	info: (message, fields) => write('info', message, fields),
	warn: (message, fields) => write('warn', message, fields),
	error: (message, fields) => write('error', message, fields),
};

export const silentLogger: Logger = {info: () => {}, warn: () => {}, error: () => {}};

function write(level: string, message: string, fields: Record<string, unknown> = {}): void {
	process.stdout.write(
		`${JSON.stringify({time: new Date().toISOString(), level, service: 'soverix_social', message, ...fields})}\n`,
	);
}
