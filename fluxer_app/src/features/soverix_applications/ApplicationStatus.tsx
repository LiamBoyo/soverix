// SPDX-License-Identifier: AGPL-3.0-or-later

import {applicationText} from '@app/features/soverix_applications/ApplicationMessages';
import styles from '@app/features/soverix_applications/Applications.module.css';
import type {SoverixApplicationStatus} from '@fluxer/constants/src/SoverixApplicationConstants';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';

const TONES: Partial<Record<SoverixApplicationStatus, string>> = {
	open: styles.statusWaiting,
	approved: styles.statusGood,
	joined: styles.statusGood,
	rejected: styles.statusBad,
};

export const ApplicationStatus: React.FC<{status: SoverixApplicationStatus}> = observer(({status}) => (
	<span className={clsx(styles.status, TONES[status])} data-flx="soverix-applications.application-status.status">
		{applicationText(`status_${status}`)}
	</span>
));
