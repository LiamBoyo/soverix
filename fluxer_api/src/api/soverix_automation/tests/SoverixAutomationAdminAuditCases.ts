// SPDX-License-Identifier: AGPL-3.0-or-later

import type {AdminAuditCoverageCase} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';
import {createUserID} from '@app/api/BrandedTypes';
import {createTestBotAccount} from '@app/api/bot/tests/BotTestUtils';
import {getUserRepository} from '@app/api/middleware/ServiceSingletons';

const BASE = '/admin/soverix/automation';

const instanceEntry = (action: string, metadata: Record<string, unknown>) => ({
	action,
	targetType: 'instance_config',
	targetId: '0',
	metadata,
});

export const SoverixAutomationAdminAuditCases: ReadonlyArray<AdminAuditCoverageCase> = [
	{
		method: 'GET',
		route: BASE,
		async prepare() {
			return {
				request: {path: BASE},
				expected: instanceEntry('get_instance_config', {section: 'soverix_automation'}),
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/enabled`,
		async prepare() {
			return {
				request: {path: `${BASE}/enabled`, body: {enabled: true}},
				expected: instanceEntry('soverix_set_automation_enabled', {enabled: 'true'}),
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/sender`,
		async prepare({harness}) {
			const {botUserId} = await createTestBotAccount(harness);
			await getUserRepository().patchUpsert(createUserID(BigInt(botUserId)), {system: true});
			return {
				request: {path: `${BASE}/sender`, body: {user_id: botUserId}},
				expected: instanceEntry('soverix_set_automation_sender', {user_id: botUserId}),
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/word-filter`,
		async prepare() {
			return {
				request: {path: `${BASE}/word-filter`, body: {enabled: true}},
				expected: instanceEntry('soverix_set_word_filter_enabled', {enabled: 'true'}),
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/protection`,
		async prepare() {
			return {
				request: {path: `${BASE}/protection`, body: {enabled: true}},
				expected: instanceEntry('soverix_set_protection_enabled', {enabled: 'true'}),
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/auto-role`,
		async prepare() {
			return {
				request: {path: `${BASE}/auto-role`, body: {enabled: true}},
				expected: instanceEntry('soverix_set_auto_role_enabled', {enabled: 'true'}),
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/case-log`,
		async prepare() {
			return {
				request: {path: `${BASE}/case-log`, body: {enabled: true}},
				expected: instanceEntry('soverix_set_case_log_enabled', {enabled: 'true'}),
			};
		},
	},
];
