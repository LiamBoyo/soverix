// SPDX-License-Identifier: AGPL-3.0-or-later

import * as Modal from '@app/features/app/components/dialogs/Modal';
import * as AuthenticationCommands from '@app/features/auth/commands/AuthenticationCommands';
import {
	CHECK_YOUR_DATE_OF_BIRTH_DESCRIPTOR,
	DateOfBirthField,
	ENTER_YOUR_DATE_OF_BIRTH_DESCRIPTOR,
} from '@app/features/auth/flow/DateOfBirthField';
import {DateOfBirthReadback} from '@app/features/auth/flow/DateOfBirthReadback';
import {readBackDateOfBirth} from '@app/features/auth/flow/DateOfBirthRules';
import {getAuthErrorMessage} from '@app/features/auth/hooks/useAuthForm';
import {markAgeBlocked} from '@app/features/auth/state/AccountEntryStorage';
import {CONTINUE_DESCRIPTOR} from '@app/features/i18n/utils/CommonMessageDescriptors';
import {failureCode} from '@app/features/platform/utils/ResponseInspection';
import styles from '@app/features/soverix_birthday/Birthday.module.css';
import {birthdayText} from '@app/features/soverix_birthday/BirthdayMessages';
import {openEnteredGuild} from '@app/features/soverix_server_home/ServerHomeCommands';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import * as AccountTierCommands from '@app/features/user/commands/AccountTierCommands';
import {getFormattingLocale} from '@app/features/user/utils/LocaleUtils';
import {APIErrorCodes} from '@fluxer/constants/src/ApiErrorCodes';
import {Trans, useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import {type FormEvent, useRef, useState} from 'react';

interface BirthdayModalProps {
	/** Runs after the server took the date, or turned it down because there is one already. */
	readonly onSettled: () => Promise<void>;
}

/** The same two steps as the upstream DateOfBirthGate: enter the date, then confirm it. Nothing is sent before that. */
export const BirthdayModal = observer(({onSettled}: BirthdayModalProps) => {
	const {i18n} = useLingui();
	const [month, setMonth] = useState('');
	const [day, setDay] = useState('');
	const [year, setYear] = useState('');
	const [error, setError] = useState<string | null>(null);
	const [confirming, setConfirming] = useState(false);
	const [submitting, setSubmitting] = useState(false);
	const fieldsRef = useRef<HTMLDivElement | null>(null);
	const readback = readBackDateOfBirth(year, month, day, getFormattingLocale());
	const focusFields = () =>
		window.requestAnimationFrame(() => fieldsRef.current?.querySelector<HTMLElement>('input')?.focus());
	const change = (set: (value: string) => void) => (value: string) => {
		setError(null);
		set(value);
	};
	const save = async () => {
		setSubmitting(true);
		setError(null);
		try {
			const entry = await AccountTierCommands.setDateOfBirth(
				`${year.padStart(4, '0')}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`,
			);
			ModalCommands.pop();
			ToastCommands.createToast({type: 'success', children: birthdayText('saved')});
			void onSettled();
			if (entry !== null) void openEnteredGuild(entry);
		} catch (caught) {
			const code = failureCode(caught);
			if (code === APIErrorCodes.ACCOUNT_BELOW_MINIMUM_AGE) {
				markAgeBlocked({accountRemoved: true});
				void AuthenticationCommands.logout({notifyServer: false});
				return;
			}
			if (code === APIErrorCodes.DATE_OF_BIRTH_ALREADY_SET) {
				ModalCommands.pop();
				ToastCommands.createToast({type: 'error', children: getAuthErrorMessage(caught, i18n)});
				void onSettled();
				return;
			}
			setError(getAuthErrorMessage(caught, i18n));
			setConfirming(false);
		} finally {
			setSubmitting(false);
		}
	};
	const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (submitting) return;
		if (readback === null) {
			setError(
				i18n._(year && month && day ? CHECK_YOUR_DATE_OF_BIRTH_DESCRIPTOR : ENTER_YOUR_DATE_OF_BIRTH_DESCRIPTOR),
			);
			focusFields();
			return;
		}
		if (confirming) void save();
		else setConfirming(true);
	};
	return (
		<Modal.Root size="small" centered data-flx="soverix-birthday.birthday-modal.root">
			<Modal.Header title={birthdayText('modalTitle')} data-flx="soverix-birthday.birthday-modal.header" />
			<Modal.Content data-flx="soverix-birthday.birthday-modal.content">
				<form className={styles.form} onSubmit={handleSubmit} data-flx="soverix-birthday.birthday-modal.form">
					<p className={styles.text} dir="auto" data-flx="soverix-birthday.birthday-modal.text">
						{birthdayText(confirming ? 'once' : 'intro')}
					</p>
					<div ref={fieldsRef} hidden={confirming} data-flx="soverix-birthday.birthday-modal.fields">
						<DateOfBirthField
							selectedMonth={month}
							selectedDay={day}
							selectedYear={year}
							onMonthChange={change(setMonth)}
							onDayChange={change(setDay)}
							onYearChange={change(setYear)}
							error={error ?? undefined}
							data-flx="soverix-birthday.birthday-modal.date-of-birth-field"
						/>
					</div>
					{confirming && readback !== null ? (
						<DateOfBirthReadback
							value={readback}
							submitting={submitting}
							confirmType="submit"
							onChange={() => {
								setConfirming(false);
								focusFields();
							}}
							data-flx="soverix-birthday.birthday-modal.readback"
						/>
					) : (
						<div className={styles.actions} data-flx="soverix-birthday.birthday-modal.actions">
							<Button
								variant="secondary"
								onClick={() => ModalCommands.pop()}
								data-flx="soverix-birthday.birthday-modal.button.cancel"
							>
								<Trans>Cancel</Trans>
							</Button>
							<Button type="submit" data-flx="soverix-birthday.birthday-modal.button.continue">
								{i18n._(CONTINUE_DESCRIPTOR)}
							</Button>
						</div>
					)}
				</form>
			</Modal.Content>
		</Modal.Root>
	);
});
