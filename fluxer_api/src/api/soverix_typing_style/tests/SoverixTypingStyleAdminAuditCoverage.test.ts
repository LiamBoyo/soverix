// SPDX-License-Identifier: AGPL-3.0-or-later

import {describeAdminAuditCoverage} from '@app/api/admin/tests/audit_coverage/AdminAuditCoverage';
import {SoverixTypingStyleAdminAuditCases} from '@app/api/soverix_typing_style/tests/SoverixTypingStyleAdminAuditCases';

describeAdminAuditCoverage('SoverixTypingStyleAdminController', SoverixTypingStyleAdminAuditCases);
