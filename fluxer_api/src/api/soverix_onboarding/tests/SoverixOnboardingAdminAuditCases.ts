// SPDX-License-Identifier: AGPL-3.0-or-later

import type {AdminAuditCoverageCase} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';
import {createGuildID} from '@app/api/BrandedTypes';
import {createGuild} from '@app/api/guild/tests/GuildTestUtils';
import {soverixOnboardingRepository as onboarding} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';

const BASE = '/admin/soverix/onboarding';

const instanceEntry = (action: string, metadata: Record<string, unknown>) => ({
	action,
	targetType: 'instance_config',
	targetId: '0',
	metadata,
});

export const SoverixOnboardingAdminAuditCases: ReadonlyArray<AdminAuditCoverageCase> = [
	{
		method: 'GET',
		route: BASE,
		async prepare() {
			return {
				request: {path: BASE},
				expected: instanceEntry('get_instance_config', {section: 'soverix_onboarding'}),
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/enabled`,
		async prepare() {
			return {
				request: {path: `${BASE}/enabled`, body: {enabled: true}},
				expected: instanceEntry('soverix_set_onboarding_enabled', {enabled: 'true'}),
			};
		},
	},
	{
		method: 'DELETE',
		route: `${BASE}/images/:guild_id`,
		async prepare({harness, admin}) {
			const {id} = await createGuild(harness, admin.token, 'Pictured');
			await onboarding.upsertImage({
				guild_id: createGuildID(BigInt(id)),
				image_id: 7n,
				hash: '0123abcd',
				uploaded_at: new Date(),
			});
			return {
				request: {path: `${BASE}/images/${id}`},
				expected: {
					action: 'soverix_remove_onboarding_image',
					targetType: 'guild',
					targetId: id,
					metadata: {image: '7/0123abcd'},
				},
			};
		},
	},
];
