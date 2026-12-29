// SPDX-License-Identifier: AGPL-3.0-or-later

import {describeAdminAuditCoverage} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';
import {SoverixNewsAdminAuditCases} from '@app/api/soverix_news/tests/SoverixNewsAdminAuditCases';

describeAdminAuditCoverage('SoverixNewsAdminController', SoverixNewsAdminAuditCases);
