// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_automation/Automation.module.css';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import type {SoverixCaseQuote} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

/** As plain text: nothing in it is formatted, and nobody is mentioned. */
export const CaseQuote: React.FC<{quote: SoverixCaseQuote}> = observer(({quote: {text, files}}) => {
	useLingui();
	return (
		<blockquote className={styles.quote} data-flx="soverix-automation.case-quote.quote">
			{[...(text ? [text] : []), ...files.map((file) => automationText(`casesQuoteFile_${file}`))].join(' ')}
		</blockquote>
	);
});
