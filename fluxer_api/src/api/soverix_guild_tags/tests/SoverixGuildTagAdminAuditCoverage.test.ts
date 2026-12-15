// SPDX-License-Identifier: AGPL-3.0-or-later

import {describeAdminAuditCoverage} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';
import {SoverixGuildTagAdminAuditCases} from '@app/api/soverix_guild_tags/tests/SoverixGuildTagAdminAuditCases';

describeAdminAuditCoverage('SoverixGuildTagAdminController', SoverixGuildTagAdminAuditCases);
