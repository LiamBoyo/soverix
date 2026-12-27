// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_automation/Automation.module.css';
import {AutomationApi, automationErrorText, type CaseMessage} from '@app/features/soverix_automation/AutomationApi';
import {type AutomationTextKey, automationText} from '@app/features/soverix_automation/AutomationMessages';
import {CaseFormModal, type CaseTarget, caseDone} from '@app/features/soverix_automation/CaseForms';
import {CaseQuote} from '@app/features/soverix_automation/CaseQuote';
import {addCaseReason} from '@app/features/soverix_automation/CaseReasons';
import {durationText} from '@app/features/soverix_automation/WordFilterDuration';
import {Button} from '@app/features/ui/button/Button';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {Spinner} from '@app/features/ui/components/Spinner';
import type {SoverixCaseWarnPreview} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useState} from 'react';

/** What the warning does. Who cannot see the history only hears about a timeout. */
function previewLines({active, times_out: timesOut}: SoverixCaseWarnPreview): Array<string> {
	const count = active && `${active.count + 1}${active.limit === null ? '' : `/${active.limit}`}`;
	return [
		...(count ? [`${automationText('casesPreviewCount')} ${count}`] : []),
		...(timesOut ? [automationText('casesPreviewTimeout')] : []),
		...(timesOut && active ? [`${automationText('casesLength')} ${durationText(active.timeout_minutes)}`] : []),
	];
}

interface CaseWarnModalProps extends CaseTarget {
	/** The message that the warning is about. */
	message?: CaseMessage;
}

const CaseWarnModal: React.FC<CaseWarnModalProps> = observer(({guildId, userId, name, message, onDone}) => {
	useLingui();
	const [text, setText] = useState('');
	const [counts, setCounts] = useState(true);
	const [notify, setNotify] = useState(true);
	const [quoted, setQuoted] = useState(true);
	const [preview, setPreview] = useState<SoverixCaseWarnPreview | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const channelId = message?.channel_id;
	const messageId = message?.message_id;
	useEffect(() => {
		let active = true;
		const asked = channelId && messageId ? {channel_id: channelId, message_id: messageId} : null;
		AutomationApi.warnPreview(guildId, userId, asked).then(
			(loaded) => active && setPreview(loaded),
			(error) => active && setFailure(automationErrorText(error)),
		);
		return () => {
			active = false;
		};
	}, [guildId, userId, channelId, messageId]);
	const source = preview?.message ?? null;
	const quote = source?.quote ?? null;
	const save = async () => {
		const {
			case: written,
			outcome,
			notified,
		} = await AutomationApi.warnMember(guildId, userId, {
			reason: text.trim(),
			counts,
			notify,
			...(message && source ? {message: {...message, quote: quoted}} : {}),
		});
		const extra: Array<AutomationTextKey> = [];
		if (outcome?.timeout === 'applied') extra.push('casesWarnTimedOut');
		if (notify && !notified) extra.push('casesWarnNotNotified');
		if (!written) extra.push('casesWarnNotStored');
		caseDone('casesWarnDone', ...extra);
		onDone?.();
	};
	const lines = preview && counts ? previewLines(preview) : [];
	const notes: Array<AutomationTextKey> = notify ? ['casesWarnReasonNote'] : ['casesWarnSilentNote'];
	if (notify && source) notes.push(quote && quoted ? 'casesWarnTellsQuote' : 'casesWarnTellsLink');
	return (
		<CaseFormModal
			title={automationText('casesWarn')}
			name={name}
			label="casesWarnReason"
			note={notes.map((key) => automationText(key)).join(' ')}
			text={text}
			onText={setText}
			danger
			waiting={message !== undefined && !preview}
			before={
				<>
					{message && !preview && !failure && <Spinner data-flx="soverix-automation.case-warn-modal.spinner" />}
					{message && failure && (
						<div className={styles.error} role="alert" data-flx="soverix-automation.case-warn-modal.failure">
							{failure}
						</div>
					)}
					{message && preview && !source && (
						<div className={styles.notice} role="status" data-flx="soverix-automation.case-warn-modal.no-message">
							{automationText('casesWarnNoMessage')}
						</div>
					)}
					{quote && (
						<>
							{quoted && <CaseQuote quote={quote} data-flx="soverix-automation.case-warn-modal.quote" />}
							<Switch
								label={automationText('casesWarnQuote')}
								description={automationText('casesWarnQuoteNote')}
								value={quoted}
								onChange={setQuoted}
								data-flx="soverix-automation.case-warn-modal.quoted"
							/>
						</>
					)}
					{source && !quote && (
						<div className={styles.notice} role="status" data-flx="soverix-automation.case-warn-modal.no-quote">
							{automationText('casesWarnNoQuote')}
						</div>
					)}
					{preview && preview.reasons.length > 0 && (
						<div
							className={styles.row}
							role="group"
							aria-label={automationText('casesReasons')}
							data-flx="soverix-automation.case-warn-modal.reasons"
						>
							{preview.reasons.map((reason) => (
								<Button
									key={reason}
									variant="secondary"
									small
									fitContent
									onClick={() => setText((current) => addCaseReason(current, reason, preview.reasons))}
									data-flx="soverix-automation.case-warn-modal.reason"
								>
									{reason}
								</Button>
							))}
						</div>
					)}
				</>
			}
			onSave={save}
			data-flx="soverix-automation.case-warn-modal.modal"
		>
			{(saving) => (
				<>
					<Switch
						label={automationText('casesWarnCounts')}
						description={automationText('casesWarnCountsNote')}
						value={counts}
						onChange={setCounts}
						disabled={saving}
						data-flx="soverix-automation.case-warn-modal.counts"
					/>
					{lines.length > 0 && (
						<div className={styles.notice} role="status" data-flx="soverix-automation.case-warn-modal.preview">
							<div data-flx="soverix-automation.case-warn-modal.preview-text">
								{lines.map((line) => (
									<div key={line} data-flx="soverix-automation.case-warn-modal.preview-line">
										{line}
									</div>
								))}
							</div>
						</div>
					)}
					<Switch
						label={automationText('casesWarnNotify')}
						value={notify}
						onChange={setNotify}
						disabled={saving}
						data-flx="soverix-automation.case-warn-modal.notify"
					/>
					{counts && !notify && (
						<div className={styles.notice} role="status" data-flx="soverix-automation.case-warn-modal.silent-counts">
							{automationText('casesWarnSilentCounts')}
						</div>
					)}
				</>
			)}
		</CaseFormModal>
	);
});

export const caseWarnModal = (props: CaseWarnModalProps) =>
	modal(() => <CaseWarnModal {...props} data-flx="soverix-automation.case-warn-modal.warn" />);
