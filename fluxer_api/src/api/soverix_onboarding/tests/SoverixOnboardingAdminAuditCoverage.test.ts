// SPDX-License-Identifier: AGPL-3.0-or-later

import {describeAdminAuditCoverage} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';
import {SoverixOnboardingAdminAuditCases} from '@app/api/soverix_onboarding/tests/SoverixOnboardingAdminAuditCases';

describeAdminAuditCoverage('SoverixOnboardingAdminController', SoverixOnboardingAdminAuditCases);
