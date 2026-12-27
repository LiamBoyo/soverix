// SPDX-License-Identifier: AGPL-3.0-or-later

import {getEmailTemplate} from '@pkgs/email/src/email_i18n/EmailI18n';
import type {EmailTemplateVariables} from '@pkgs/email/src/email_i18n/EmailI18nTypes';
import type {EmailTemplate} from '@pkgs/email/src/email_i18n/EmailI18nTypes.generated';

type ReportTemplateKey = 'report_resolved' | 'dsa_report_resolved';

const COORDINATOR_EN = ' In the EU, you can also complain to the Digital Services Coordinator in your country.';
const COORDINATOR_HU =
	' Az EU-ban az orsz\u00e1god digit\u00e1lis szolg\u00e1ltat\u00e1si koordin\u00e1tor\u00e1n\u00e1l is panaszt tehetsz.';

/*
 * The upstream note of the report emails ends with a sentence on dispute settlement bodies, which links to a help page
 * Soverix does not have. With an appeals address of Soverix that sentence only names the Digital Services Coordinator.
 * Upstream shows the sentence only when there is an appeals address, so the same note without one tells where it
 * starts, in every language. Languages other than Hungarian get the English sentence.
 */
export function soverixReportNote<T extends ReportTemplateKey>(
	templateKey: T,
	locale: string | null,
	template: EmailTemplate,
	variables: EmailTemplateVariables[T],
	productName: string,
): {note?: string} {
	const noteWith = (appealsEmail: string | null): string => {
		const result = getEmailTemplate(
			templateKey,
			locale,
			{...variables, appeals_email: appealsEmail, reply: 'yes'},
			productName,
		);
		return (result.ok && result.value.note) || '';
	};
	const base = noteWith(null);
	const full = noteWith(variables.appeals_email);
	const sentence = full.startsWith(base) ? full.slice(base.length) : '';
	const {note} = template;
	if (!note || !sentence.includes('<dsa>') || !note.endsWith(sentence)) return {};
	const isHungarian = locale === 'hu' || locale?.startsWith('hu-');
	return {note: note.slice(0, -sentence.length) + (isHungarian ? COORDINATOR_HU : COORDINATOR_EN)};
}
