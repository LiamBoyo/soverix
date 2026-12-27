// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import * as Modal from '@app/features/app/components/dialogs/Modal';
import styles from '@app/features/soverix_automation/Automation.module.css';
import {AutomationApi, automationErrorText} from '@app/features/soverix_automation/AutomationApi';
import {type AutomationTextKey, automationText} from '@app/features/soverix_automation/AutomationMessages';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Textarea} from '@app/features/ui/components/form/FormInput';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {SOVERIX_CASE_TEXT_MAX_LENGTH} from '@fluxer/constants/src/SoverixCaseConstants';
import type {SoverixCase} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useState} from 'react';

/* What moderators write: a warning, a note, or another text for a case. */

interface CaseTextModalProps {
	title: string;
	name: string;
	label: AutomationTextKey;
	note: AutomationTextKey;
	initial?: string;
	/** Offers what only a warning has: whether it counts, and whether the member is told. */
	isWarning?: boolean;
	/** Throws what the API answered. */
	onSave: (text: string, counts: boolean, notify: boolean) => Promise<void>;
}

const CaseTextModal: React.FC<CaseTextModalProps> = observer(
	({title, name, label, note, initial = '', isWarning = false, onSave}) => {
		useLingui();
		const [text, setText] = useState(initial);
		const [counts, setCounts] = useState(true);
		const [notify, setNotify] = useState(true);
		const [error, setError] = useState<string | null>(null);
		const [saving, setSaving] = useState(false);
		const save = async () => {
			const key = ModalCommands.getTopModalKey();
			setSaving(true);
			setError(null);
			try {
				await onSave(text.trim(), counts, notify);
				if (key === null) ModalCommands.pop();
				else ModalCommands.popWithKey(key);
			} catch (failure) {
				setError(automationErrorText(failure));
				setSaving(false);
			}
		};
		return (
			<Modal.Root size="small" centered data-flx="soverix-automation.case-forms.modal">
				<Modal.Header title={title} data-flx="soverix-automation.case-forms.header" />
				<Modal.Content data-flx="soverix-automation.case-forms.content">
					<Modal.ContentLayout data-flx="soverix-automation.case-forms.layout">
						<strong data-flx="soverix-automation.case-forms.name">{name}</strong>
						<Textarea
							label={automationText(label)}
							value={text}
							onChange={(event) => setText(event.target.value)}
							maxLength={SOVERIX_CASE_TEXT_MAX_LENGTH}
							minRows={3}
							disabled={saving}
							data-flx="soverix-automation.case-forms.text"
						/>
						<div className={styles.notice} role="note" data-flx="soverix-automation.case-forms.note">
							{automationText(isWarning && !notify ? 'casesWarnSilentNote' : note)}
						</div>
						{isWarning && (
							<Switch
								label={automationText('casesWarnCounts')}
								description={automationText('casesWarnCountsNote')}
								value={counts}
								onChange={setCounts}
								disabled={saving}
								data-flx="soverix-automation.case-forms.counts"
							/>
						)}
						{isWarning && (
							<Switch
								label={automationText('casesWarnNotify')}
								value={notify}
								onChange={setNotify}
								disabled={saving}
								data-flx="soverix-automation.case-forms.notify"
							/>
						)}
						{isWarning && counts && !notify && (
							<div className={styles.notice} role="status" data-flx="soverix-automation.case-forms.silent-counts">
								{automationText('casesWarnSilentCounts')}
							</div>
						)}
						{error && (
							<div className={styles.error} role="alert" data-flx="soverix-automation.case-forms.error">
								{error}
							</div>
						)}
					</Modal.ContentLayout>
				</Modal.Content>
				<Modal.Footer data-flx="soverix-automation.case-forms.footer">
					<Button
						variant="secondary"
						onClick={() => ModalCommands.pop()}
						disabled={saving}
						data-flx="soverix-automation.case-forms.cancel"
					>
						{automationText('casesCancel')}
					</Button>
					<Button
						variant={isWarning ? 'danger' : 'primary'}
						onClick={() => void save()}
						disabled={text.trim() === ''}
						submitting={saving}
						data-flx="soverix-automation.case-forms.save"
					>
						{isWarning ? title : automationText('casesSend')}
					</Button>
				</Modal.Footer>
			</Modal.Root>
		);
	},
);

interface CaseTarget {
	guildId: string;
	userId: string;
	name: string;
	onDone?: () => void;
}

const done = (...keys: Array<AutomationTextKey>) =>
	ToastCommands.createToast({type: 'success', children: keys.map((key) => automationText(key)).join(' ')});

export const caseWarnModal = ({guildId, userId, name, onDone}: CaseTarget) =>
	modal(() => (
		<CaseTextModal
			title={automationText('casesWarn')}
			name={name}
			label="casesWarnReason"
			note="casesWarnReasonNote"
			isWarning
			onSave={async (reason, counts, notify) => {
				const {
					case: written,
					outcome,
					notified,
				} = await AutomationApi.warnMember(guildId, userId, {
					reason,
					counts,
					notify,
				});
				const extra: Array<AutomationTextKey> = [];
				if (outcome?.timeout === 'applied') extra.push('casesWarnTimedOut');
				if (notify && !notified) extra.push('casesWarnNotNotified');
				if (!written) extra.push('casesWarnNotStored');
				done('casesWarnDone', ...extra);
				onDone?.();
			}}
			data-flx="soverix-automation.case-forms.warn"
		/>
	));

export const caseNoteModal = ({guildId, userId, name, onDone}: CaseTarget) =>
	modal(() => (
		<CaseTextModal
			title={automationText('casesNote')}
			name={name}
			label="casesNoteText"
			note="casesNoteTextNote"
			onSave={async (text) => {
				await AutomationApi.addCaseNote(guildId, userId, text);
				done('casesNoteDone');
				onDone?.();
			}}
			data-flx="soverix-automation.case-forms.add-note"
		/>
	));

export const caseTitle = ({number, kind}: SoverixCase) => `#${number} · ${automationText(`casesKind_${kind}`)}`;

export const caseEditModal = (guildId: string, entry: SoverixCase, name: string, onDone: () => void) =>
	modal(() => (
		<CaseTextModal
			title={caseTitle(entry)}
			name={name}
			label={entry.kind === 'note' ? 'casesNoteText' : 'casesWarnReason'}
			note={entry.kind === 'note' ? 'casesNoteTextNote' : 'casesEditReasonNote'}
			initial={entry.text ?? ''}
			onSave={async (text) => {
				await AutomationApi.editCase(guildId, entry.number, text);
				done('casesEditDone');
				onDone();
			}}
			data-flx="soverix-automation.case-forms.edit"
		/>
	));

export const caseVoidModal = (guildId: string, entry: SoverixCase, name: string, onDone: () => void) =>
	modal(() => (
		<ConfirmModal
			title={`${automationText('casesVoid')}: ${caseTitle(entry)}`}
			description={
				<div className={styles.section} data-flx="soverix-automation.case-forms.void-description">
					<strong data-flx="soverix-automation.case-forms.void-name">{name}</strong>
					<div data-flx="soverix-automation.case-forms.void-note">{automationText('casesVoidNote')}</div>
					{entry.kind !== 'note' && (
						<div className={styles.notice} role="note" data-flx="soverix-automation.case-forms.void-running">
							{automationText('casesVoidRunning')}
						</div>
					)}
				</div>
			}
			primaryText={automationText('casesVoid')}
			primaryVariant="danger"
			onPrimary={async () => {
				try {
					await AutomationApi.voidCase(guildId, entry.number);
					done('casesVoidDone');
				} catch (error) {
					ToastCommands.createToast({type: 'error', children: automationErrorText(error)});
				}
				onDone();
			}}
			data-flx="soverix-automation.case-forms.void"
		/>
	));
