// SPDX-License-Identifier: AGPL-3.0-or-later

import {text} from 'node:stream/consumers';

const USAGE = `usage: SoverixNewsEntrypoint <check|import> < WHATSNEW-<tag>.json

check   only validates the file; needs no configuration
import  adds the file as a draft of What's New, unless the release has an entry already
`;

async function initialize(): Promise<void> {
	const [{initializeConfig}, {initializeLogger}, {Config}, {Logger}] = await Promise.all([
		import('@app/api/Config'),
		import('@app/api/Logger'),
		import('@app/Config'),
		import('@app/Logger'),
	]);
	initializeConfig(Config);
	initializeLogger(Logger);
}

async function main(command: string | undefined): Promise<number> {
	if (command !== 'check' && command !== 'import') {
		process.stderr.write(USAGE);
		return 2;
	}
	try {
		const input = await text(process.stdin);
		if (command === 'import') await initialize();
		const {parseSoverixNewsReleaseFile, runSoverixNewsImport} = await import(
			'@app/api/soverix_news/SoverixNewsReleaseCli'
		);
		const file = parseSoverixNewsReleaseFile(input);
		const report = command === 'check' ? {result: 'valid', release: file.release} : await runSoverixNewsImport(file);
		process.stdout.write(`${JSON.stringify(report)}\n`);
		return 0;
	} catch (error) {
		process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
		return 1;
	}
}

// Some shared services keep connections open. Nothing is left to do here.
process.exit(await main(process.argv[2]));
