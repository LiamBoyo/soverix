// SPDX-License-Identifier: AGPL-3.0-or-later

import {ExternalLink} from '@app/features/app/components/shared/ExternalLink';
import styles from '@app/features/auth/flow/AccountRestrictionScreen.module.css';
import {appealDeadlineText, appealText} from '@app/features/soverix_appeals/AppealMessages';
import {useLingui} from '@lingui/react';

interface SoverixAppealOptionsProps {
	email: string;
	formUrl: string;
	deadline: string | null;
	hasDecisionId: boolean;
}

/** The two ways to appeal, in place of the upstream sentence that only knows an email address. */
export function SoverixAppealOptions({email, formUrl, deadline, hasDecisionId}: SoverixAppealOptionsProps) {
	useLingui();
	return (
		<>
			<p className={styles.text} data-flx="soverix-appeals.appeal-options.intro">
				{appealText('intro')}
			</p>
			<p className={styles.text} data-flx="soverix-appeals.appeal-options.form">
				{appealText('form')}{' '}
				<ExternalLink href={formUrl} data-flx="soverix-appeals.appeal-options.form-link">
					{formUrl}
				</ExternalLink>
			</p>
			<p className={styles.text} data-flx="soverix-appeals.appeal-options.email">
				{appealText('email')}{' '}
				<ExternalLink href={`mailto:${email}`} data-flx="soverix-appeals.appeal-options.email-link">
					{email}
				</ExternalLink>
			</p>
			<p className={styles.text} data-flx="soverix-appeals.appeal-options.include">
				{appealText(hasDecisionId ? 'includeWithDecision' : 'include')}
			</p>
			{deadline == null ? null : (
				<p className={styles.text} data-flx="soverix-appeals.appeal-options.deadline">
					{appealDeadlineText(deadline)}
				</p>
			)}
		</>
	);
}
