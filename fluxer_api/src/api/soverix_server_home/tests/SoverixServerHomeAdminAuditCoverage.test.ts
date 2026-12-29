// SPDX-License-Identifier: AGPL-3.0-or-later

import {describeAdminAuditCoverage} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';
import {SoverixServerHomeAdminAuditCases} from '@app/api/soverix_server_home/tests/SoverixServerHomeAdminAuditCases';

describeAdminAuditCoverage('SoverixServerHomeAdminController', SoverixServerHomeAdminAuditCases);
