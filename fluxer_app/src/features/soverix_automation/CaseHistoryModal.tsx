// SPDX-License-Identifier: AGPL-3.0-or-later

import * as Modal from '@app/features/app/components/dialogs/Modal';
import Authentication from '@app/features/auth/state/Authentication';
import styles from '@app/features/soverix_automation/Automation.module.css';
import {AutomationApi} from '@app/features/soverix_automation/AutomationApi';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {useCaseAccess} from '@app/features/soverix_automation/CaseAccess';
import {caseNoteModal} from '@app/features/soverix_automation/CaseForms';
import {CaseList} from '@app/features/soverix_automation/CaseList';
import {caseWarnModal} from '@app/features/soverix_automation/CaseWarnModal';
import {warningLines, warningsResetModal} from '@app/features/soverix_automation/WordFilterWarningsReset';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {SOVERIX_CASE_KINDS} from '@fluxer/constants/src/SoverixCaseConstants';
import type {SoverixCaseSummary} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
import type {SoverixWordFilterMemberWarnings} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useState} from 'react';

interface CaseHistoryModalProps {
	guildId: string;
	userId: string;
	name: string;
	/** Whether the user can be warned: no bot, and below the reader. */
	canWarn: boolean;
}

/** Everything that happened to one member in this community. */
export const CaseHistoryModal: React.FC<CaseHistoryModalProps> = observer(({guildId, userId, name, canWarn}) => {
	useLingui();
	const access = useCaseAccess(guildId);
	const [summary, setSummary] = useState<SoverixCaseSummary | null>(null);
	const [warnings, setWarnings] = useState<SoverixWordFilterMemberWarnings | null>(null);
	const [version, setVersion] = useState(0);
	const reload = () => setVersion((current) => current + 1);
	const [summaryVersion, setSummaryVersion] = useState(0);
	useEffect(() => {
		let active = true;
		AutomationApi.caseSummary(guildId, userId).then(
			(loaded) => active && setSummary(loaded),
			// The list below tells what is wrong.
			() => active && setSummary(null),
		);
		AutomationApi.memberWarnings(guildId, userId).then(
			(loaded) => active && setWarnings(loaded),
			() => active && setWarnings(null),
		);
		return () => {
			active = false;
		};
	}, [guildId, userId, version, summaryVersion]);
	const counts = SOVERIX_CASE_KINDS.flatMap((kind) => {
		const count = summary?.counts[kind];
		return count ? [`${automationText(`casesKind_${kind}`)}: ${count}`] : [];
	});
	if (summary?.voided) counts.push(`${automationText('casesHistoryVoided')} ${summary.voided}`);
	const target = {guildId, userId, name, onDone: reload};
	const isSelf = userId === Authentication.currentUserId;
	return (
		<Modal.Root size="medium" centered data-flx="soverix-automation.case-history-modal.modal">
			<Modal.Header
				title={`${automationText('casesHistory')}: ${name}`}
				data-flx="soverix-automation.case-history-modal.header"
			/>
			<Modal.Content data-flx="soverix-automation.case-history-modal.content">
				<Modal.ContentLayout data-flx="soverix-automation.case-history-modal.layout">
					{counts.length > 0 && (
						<div className={styles.muted} data-flx="soverix-automation.case-history-modal.summary">
							{counts.join(' · ')}
						</div>
					)}
					{warnings && warnings.count > 0 && (
						<div className={styles.notice} data-flx="soverix-automation.case-history-modal.active">
							<div data-flx="soverix-automation.case-history-modal.active-text">
								<strong data-flx="soverix-automation.case-history-modal.active-title">
									{automationText('wordsWarnings')}
								</strong>
								{warningLines(warnings).map((line) => (
									<div key={line} data-flx="soverix-automation.case-history-modal.active-line">
										{line}
									</div>
								))}
							</div>
							{access?.manage && (
								<Button
									variant="secondary"
									small
									fitContent
									onClick={() =>
										ModalCommands.push(
											modal(() => warningsResetModal({guildId, userId, name, warnings, onReset: reload})),
										)
									}
									data-flx="soverix-automation.case-history-modal.reset"
								>
									{automationText('wordsReset')}
								</Button>
							)}
						</div>
					)}
					{access && !access.enabled && (
						<div className={styles.notice} role="note" data-flx="soverix-automation.case-history-modal.off">
							{automationText('casesHistoryOff')}
						</div>
					)}
					{access?.enabled && !isSelf && (
						<div className={styles.row} data-flx="soverix-automation.case-history-modal.actions">
							{access.warn && canWarn && (
								<Button
									small
									fitContent
									onClick={() => ModalCommands.push(caseWarnModal(target))}
									data-flx="soverix-automation.case-history-modal.warn"
								>
									{automationText('casesWarn')}
								</Button>
							)}
							{access.view && (
								<Button
									variant="secondary"
									small
									fitContent
									onClick={() => ModalCommands.push(caseNoteModal(target))}
									data-flx="soverix-automation.case-history-modal.note"
								>
									{automationText('casesNote')}
								</Button>
							)}
						</div>
					)}
					<CaseList
						key={version}
						guildId={guildId}
						userId={userId}
						onChange={() => setSummaryVersion((current) => current + 1)}
						data-flx="soverix-automation.case-history-modal.list"
					/>
				</Modal.ContentLayout>
			</Modal.Content>
			<Modal.Footer data-flx="soverix-automation.case-history-modal.footer">
				<Button
					variant="secondary"
					onClick={() => ModalCommands.pop()}
					data-flx="soverix-automation.case-history-modal.close"
				>
					{automationText('casesClose')}
				</Button>
			</Modal.Footer>
		</Modal.Root>
	);
});
