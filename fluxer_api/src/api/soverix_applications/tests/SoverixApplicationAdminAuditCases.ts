// SPDX-License-Identifier: AGPL-3.0-or-later

import type {AdminAuditCoverageCase} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';

const BASE = '/admin/soverix/applications';

const instanceEntry = (action: string, metadata: Record<string, unknown>) => ({
	action,
	targetType: 'instance_config',
	targetId: '0',
	metadata,
});

export const SoverixApplicationAdminAuditCases: ReadonlyArray<AdminAuditCoverageCase> = [
	{
		method: 'GET',
		route: BASE,
		async prepare() {
			return {
				request: {path: BASE},
				expected: instanceEntry('get_instance_config', {section: 'soverix_applications'}),
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/enabled`,
		async prepare() {
			return {
				request: {path: `${BASE}/enabled`, body: {enabled: true}},
				expected: instanceEntry('soverix_set_applications_enabled', {enabled: 'true'}),
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/stopped`,
		async prepare() {
			return {
				request: {path: `${BASE}/stopped`, body: {stopped: false}},
				expected: instanceEntry('soverix_set_applications_stopped', {stopped: 'false'}),
			};
		},
	},
];
