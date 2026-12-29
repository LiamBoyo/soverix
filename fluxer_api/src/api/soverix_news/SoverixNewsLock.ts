// SPDX-License-Identifier: AGPL-3.0-or-later

import {getCacheService} from '@app/api/middleware/ServiceSingletons';
import {newsBusyError} from '@app/api/soverix_news/SoverixNewsErrors';

const TTL_SECONDS = 10;
const WAIT_MS = 5000;
const RETRY_MS = 50;

/** Rows are written as a whole, so two changes of one row must not overlap. Only for short database work. */
export async function withSoverixNewsLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
	const cache = getCacheService();
	const key = `soverix-news:${name}`;
	const deadline = Date.now() + WAIT_MS;
	let token = await cache.acquireLock(key, TTL_SECONDS);
	while (!token) {
		if (Date.now() >= deadline) throw newsBusyError();
		await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
		token = await cache.acquireLock(key, TTL_SECONDS);
	}
	try {
		return await fn();
	} finally {
		await cache.releaseLock(key, token);
	}
}
