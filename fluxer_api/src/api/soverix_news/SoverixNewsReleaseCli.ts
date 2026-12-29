// SPDX-License-Identifier: AGPL-3.0-or-later

import {importSoverixNewsRelease, type SoverixNewsImportResult} from '@app/api/soverix_news/SoverixNewsEntries';
import {SoverixNewsReleaseFile} from '@fluxer/schema/src/domains/instance/SoverixNewsSchemas';

export const SOVERIX_NEWS_IMPORT_ACTION = 'soverix_import_news_entry';

/** Reads WHATSNEW-<tag>.json. The errors go to the person who runs the release scripts. */
export function parseSoverixNewsReleaseFile(text: string): SoverixNewsReleaseFile {
	const parsed = SoverixNewsReleaseFile.safeParse(JSON.parse(text));
	if (parsed.success) return parsed.data;
	const issues = parsed.error.issues.flatMap((issue) =>
		issue.code === 'invalid_union' ? issue.errors.flat() : [issue],
	);
	throw new Error(issues.map(({path, message}) => `${path.join('.') || 'file'}: ${message}`).join('\n'));
}

/** Runs once in the API container at the end of a deploy, so no admin token is needed. Only ever adds a draft. */
export async function runSoverixNewsImport(file: SoverixNewsReleaseFile): Promise<SoverixNewsImportResult> {
	const [
		{openMigrationDatabase},
		{createSnowflakeService},
		{AdminRepository},
		{AdminAuditService},
		{initializeSearch, shutdownSearch},
		{enableSearchTaskTracking, drainSearchTasks},
		{SYSTEM_USER_ID},
		{Logger},
	] = await Promise.all([
		import('@app/api/migrate/MigrationDatabase'),
		import('@app/api/middleware/ServiceRegistry'),
		import('@app/api/admin/AdminRepository'),
		import('@app/api/admin/services/AdminAuditService'),
		import('@app/api/SearchFactory'),
		import('@app/api/search/SearchTaskTracker'),
		import('@app/api/constants/Core'),
		import('@app/api/Logger'),
	]);
	const closeDatabase = await openMigrationDatabase();
	const snowflakes = createSnowflakeService();
	try {
		return await importSoverixNewsRelease(file, async () => {
			await snowflakes.initialize();
			// The admin panel lists the audit log from the search index. Without search the entry is only in the database.
			enableSearchTaskTracking();
			await initializeSearch().catch((error: unknown) => Logger.warn({error}, 'No search for the news import'));
			await new AdminAuditService(new AdminRepository(), snowflakes).createAuditLog({
				adminUserId: SYSTEM_USER_ID,
				targetType: 'instance_config',
				targetId: 0n,
				action: SOVERIX_NEWS_IMPORT_ACTION,
				auditLogReason: null,
				metadata: new Map([
					['release', file.release],
					['status', 'draft'],
				]),
			});
			await drainSearchTasks();
		});
	} finally {
		await shutdownSearch();
		await snowflakes.shutdown();
		await closeDatabase();
	}
}
