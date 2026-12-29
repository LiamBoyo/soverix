// SPDX-License-Identifier: AGPL-3.0-or-later

import type {AdminAuditCoverageCase} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';
import {createGuildID} from '@app/api/BrandedTypes';
import {createGuild} from '@app/api/guild/tests/GuildTestUtils';
import {soverixServerHomeRepository as homes} from '@app/api/soverix_server_home/SoverixServerHomeRepository';

const BASE = '/admin/soverix/server-home';

const instanceEntry = (action: string, metadata: Record<string, unknown>) => ({
	action,
	targetType: 'instance_config',
	targetId: '0',
	metadata,
});

export const SoverixServerHomeAdminAuditCases: ReadonlyArray<AdminAuditCoverageCase> = [
	{
		method: 'GET',
		route: BASE,
		async prepare() {
			return {
				request: {path: BASE},
				expected: instanceEntry('get_instance_config', {section: 'soverix_server_home'}),
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/enabled`,
		async prepare() {
			return {
				request: {path: `${BASE}/enabled`, body: {enabled: true}},
				expected: instanceEntry('soverix_set_server_home_enabled', {enabled: 'true'}),
			};
		},
	},
	{
		method: 'DELETE',
		route: `${BASE}/covers/:guild_id`,
		async prepare({harness, admin}) {
			const {id} = await createGuild(harness, admin.token, 'Covered');
			await homes.upsertCover({
				guild_id: createGuildID(BigInt(id)),
				cover_id: 7n,
				hash: '0123abcd',
				uploaded_at: new Date(),
			});
			return {
				request: {path: `${BASE}/covers/${id}`},
				expected: {
					action: 'soverix_remove_server_home_cover',
					targetType: 'guild',
					targetId: id,
					metadata: {cover: '7/0123abcd'},
				},
			};
		},
	},
];
