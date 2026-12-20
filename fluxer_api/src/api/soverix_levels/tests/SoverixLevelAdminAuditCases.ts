// SPDX-License-Identifier: AGPL-3.0-or-later

import type {AdminAuditCoverageCase} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';
import {createTestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {clearSoverixLevelConfigCache} from '@app/api/soverix_levels/SoverixLevelService';
import {SOVERIX_LEVEL_DEFAULT_TUNING} from '@fluxer/constants/src/SoverixLevelConstants';

const BASE = '/admin/soverix/levels';

const instanceEntry = (action: string, metadata: Record<string, unknown>) => ({
	action,
	targetType: 'instance_config',
	targetId: '0',
	metadata,
});

const TUNING = {...SOVERIX_LEVEL_DEFAULT_TUNING, msg_cooldown_s: 90};

export const SoverixLevelAdminAuditCases: ReadonlyArray<AdminAuditCoverageCase> = [
	{
		method: 'GET',
		route: BASE,
		async prepare() {
			return {
				request: {path: BASE},
				expected: instanceEntry('get_instance_config', {section: 'soverix_levels'}),
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/mode`,
		async prepare() {
			clearSoverixLevelConfigCache();
			return {
				request: {path: `${BASE}/mode`, body: {mode: 'shadow'}},
				expected: instanceEntry('soverix_set_levels_mode', {mode: 'shadow', before: 'off'}),
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/tuning`,
		async prepare() {
			return {
				request: {path: `${BASE}/tuning`, body: TUNING},
				expected: instanceEntry('soverix_set_levels_tuning', {tuning: JSON.stringify(TUNING)}),
			};
		},
	},
	{
		method: 'GET',
		route: `${BASE}/anomalies`,
		async prepare() {
			return {
				request: {path: `${BASE}/anomalies`},
				expected: instanceEntry('get_instance_config', {section: 'soverix_levels_anomalies'}),
			};
		},
	},
	{
		method: 'POST',
		route: `${BASE}/leaderboard/rebuild`,
		async prepare() {
			return {
				request: {path: `${BASE}/leaderboard/rebuild`},
				expected: instanceEntry('soverix_rebuild_levels_leaderboard', {users: '0', listed: '0'}),
			};
		},
	},
	{
		method: 'GET',
		route: `${BASE}/users/:user_id`,
		async prepare({harness}) {
			const target = await createTestAccount(harness);
			return {
				request: {path: `${BASE}/users/${target.userId}`},
				expected: {
					action: 'get_user',
					targetType: 'user',
					targetId: target.userId,
					metadata: {section: 'soverix_level'},
				},
			};
		},
	},
	{
		method: 'POST',
		route: `${BASE}/users/:user_id/adjust`,
		async prepare({harness}) {
			const target = await createTestAccount(harness);
			return {
				request: {path: `${BASE}/users/${target.userId}/adjust`, body: {delta: 50, reason: 'event prize'}},
				expected: {
					action: 'soverix_adjust_level_xp',
					targetType: 'user',
					targetId: target.userId,
					metadata: {delta: '50', reason: 'event prize', total_before: '0', total_after: '50'},
				},
			};
		},
	},
	{
		method: 'PUT',
		route: `${BASE}/users/:user_id/exclusion`,
		async prepare({harness}) {
			const target = await createTestAccount(harness);
			return {
				request: {path: `${BASE}/users/${target.userId}/exclusion`, body: {excluded: true, reason: 'farming'}},
				expected: {
					action: 'soverix_exclude_from_levels',
					targetType: 'user',
					targetId: target.userId,
					metadata: {reason: 'farming'},
				},
			};
		},
	},
];
