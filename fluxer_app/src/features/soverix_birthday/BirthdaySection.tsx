// SPDX-License-Identifier: AGPL-3.0-or-later

import {readBackDateOfBirth} from '@app/features/auth/flow/DateOfBirthRules';
import {http} from '@app/features/platform/transport/RestTransport';
import styles from '@app/features/soverix_birthday/Birthday.module.css';
import {birthdayText} from '@app/features/soverix_birthday/BirthdayMessages';
import {BirthdayModal} from '@app/features/soverix_birthday/BirthdayModal';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {
	AccountSecurityCard,
	AccountSecurityRow,
} from '@app/features/user/components/modals/tabs/account_security_tab/AccountSecurityCard';
import {getFormattingLocale} from '@app/features/user/utils/LocaleUtils';
import type {SoverixBirthdayResponse} from '@fluxer/schema/src/domains/user/SoverixBirthdaySchemas';
import {LockSimpleIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import {useCallback, useEffect, useRef, useState} from 'react';

function formatDate(date: string): string {
	const [year, month, day] = date.split('-');
	return readBackDateOfBirth(year, month, day, getFormattingLocale())?.label ?? date;
}

/** Shown once the answer is there. An older API without the endpoint, or an instance that does not ask, shows nothing. */
export const BirthdaySection = observer(() => {
	const [birthday, setBirthday] = useState<SoverixBirthdayResponse | null>(null);
	const mounted = useRef(true);
	const refresh = useCallback(async () => {
		try {
			const {body} = await http.get<SoverixBirthdayResponse>('/users/@me/soverix-birthday');
			if (mounted.current) setBirthday(body);
		} catch {
			// Keep what is shown.
		}
	}, []);
	useEffect(() => {
		mounted.current = true;
		void refresh();
		return () => {
			mounted.current = false;
		};
	}, [refresh]);
	if (!birthday || (!birthday.date_of_birth && !birthday.can_set)) return null;
	const {date_of_birth: date} = birthday;
	return (
		<AccountSecurityCard aria-label={birthdayText('title')} data-flx="soverix-birthday.birthday-section.card">
			{date ? (
				<AccountSecurityRow
					label={birthdayText('title')}
					description={birthdayText('locked')}
					data-flx="soverix-birthday.birthday-section.row--locked"
				>
					<span className={styles.date} data-flx="soverix-birthday.birthday-section.date">
						<LockSimpleIcon
							className={styles.lock}
							size={remFromPx(16)}
							weight="fill"
							aria-label={birthdayText('lockLabel')}
							data-flx="soverix-birthday.birthday-section.lock"
						/>
						{formatDate(date)}
					</span>
				</AccountSecurityRow>
			) : (
				<AccountSecurityRow
					label={birthdayText('title')}
					description={birthdayText('notSet')}
					data-flx="soverix-birthday.birthday-section.row--empty"
				>
					<Button
						variant="secondary"
						small={true}
						onClick={() =>
							ModalCommands.push(
								modal(() => (
									<BirthdayModal onSettled={refresh} data-flx="soverix-birthday.birthday-section.birthday-modal" />
								)),
							)
						}
						data-flx="soverix-birthday.birthday-section.button.add"
					>
						{birthdayText('add')}
					</Button>
				</AccountSecurityRow>
			)}
		</AccountSecurityCard>
	);
});
