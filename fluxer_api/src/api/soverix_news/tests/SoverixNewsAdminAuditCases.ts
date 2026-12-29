// SPDX-License-Identifier: AGPL-3.0-or-later

import type {AdminAuditCoverageCase} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';
import {getPngDataUrl} from '@app/api/emoji/tests/EmojiTestUtils';
import {createSoverixNewsEntry} from '@app/api/soverix_news/SoverixNewsEntries';
import {SoverixNewsEntryRequest} from '@fluxer/schema/src/domains/instance/SoverixNewsSchemas';
import {expect} from 'vitest';

const BASE = '/admin/soverix/news';
const ENTRY = `${BASE}/entries/:entry_id`;
const CONTENT = {title: {en: 'Audited'}, sections: [{type: 'new', body: {en: 'Text'}}]};

const instanceEntry = (action: string, metadata: Record<string, unknown>) => ({
	action,
	targetType: 'instance_config',
	targetId: '0',
	metadata,
});

export function pngOfWidth(width: number): string {
	const bytes = Buffer.from(getPngDataUrl().split(',')[1]!, 'base64');
	bytes.writeUInt32BE(width, 16);
	bytes.writeUInt32BE(480, 20);
	return `data:image/png;base64,${bytes.toString('base64')}`;
}

function entryCase(
	method: 'PUT' | 'POST' | 'DELETE',
	suffix: string,
	action: string,
	body?: unknown,
	metadata: Record<string, unknown> = {},
): AdminAuditCoverageCase {
	return {
		method,
		route: `${ENTRY}${suffix}`,
		async prepare() {
			const {id} = await createSoverixNewsEntry(SoverixNewsEntryRequest.parse(CONTENT));
			return {
				request: {path: `${BASE}/entries/${id}${suffix}`, body},
				expected: instanceEntry(action, {entry_id: id, title: 'Audited', ...metadata}),
			};
		},
	};
}

export const SoverixNewsAdminAuditCases: ReadonlyArray<AdminAuditCoverageCase> = [
	{
		method: 'GET',
		route: BASE,
		async prepare() {
			return {request: {path: BASE}, expected: instanceEntry('get_instance_config', {section: 'soverix_news'})};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/config`,
		async prepare() {
			return {
				request: {path: `${BASE}/config`, body: {enabled: true, popup_gap_days: 5}},
				expected: instanceEntry('soverix_update_news_config', {enabled: 'true', popup_gap_days: '5'}),
			};
		},
	},
	{
		method: 'POST',
		route: `${BASE}/entries`,
		async prepare() {
			return {
				request: {path: `${BASE}/entries`, body: CONTENT},
				expected: instanceEntry('soverix_create_news_entry', {entry_id: expect.any(String), title: 'Audited'}),
			};
		},
	},
	entryCase('PUT', '', 'soverix_update_news_entry', CONTENT),
	entryCase('DELETE', '', 'soverix_delete_news_entry'),
	entryCase('POST', '/publish', 'soverix_publish_news_entry', {}, {publish_at: expect.any(String)}),
	entryCase('POST', '/unpublish', 'soverix_unpublish_news_entry'),
	entryCase('PUT', '/cover', 'soverix_set_news_cover', {image: pngOfWidth(1280)}),
	entryCase('DELETE', '/cover', 'soverix_remove_news_cover'),
];
