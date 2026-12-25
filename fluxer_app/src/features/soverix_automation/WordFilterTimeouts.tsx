// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import * as GuildMemberCommands from '@app/features/member/commands/GuildMemberCommands';
import styles from '@app/features/soverix_automation/Automation.module.css';
import {AutomationApi} from '@app/features/soverix_automation/AutomationApi';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {usePages} from '@app/features/soverix_automation/UsePages';
import {nameOf} from '@app/features/soverix_automation/WordFilterWarnings';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Pagination} from '@app/features/ui/components/Pagination';
import {Spinner} from '@app/features/ui/components/Spinner';
import {getFormattedDateTime} from '@app/features/user/utils/DateFormatting';
import type {SoverixWordFilterTimedOutMember} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

const PAGE_SLOTS = 7;

function removeTimeoutModal(guildId: string, member: SoverixWordFilterTimedOutMember, onDone: () => void) {
	const remove = async () => {
		try {
			// The ordinary member update: the API checks the permissions and writes the audit log.
			await GuildMemberCommands.timeout(guildId, member.user_id, null);
			ToastCommands.createToast({type: 'success', children: automationText('wordsTimeoutsRemoved'), timeout: 3000});
		} catch {
			ToastCommands.createToast({type: 'error', children: automationText('wordsTimeoutsRemoveFailed'), timeout: 5000});
		}
		onDone();
	};
	return (
		<ConfirmModal
			title={automationText('wordsTimeoutsRemove')}
			description={
				<div className={styles.section} data-flx="soverix-automation.word-filter-timeouts.description">
					<strong data-flx="soverix-automation.word-filter-timeouts.modal-name">{nameOf(member)}</strong>
					<div data-flx="soverix-automation.word-filter-timeouts.modal-note">
						{automationText('wordsTimeoutsRemoveNote')}
					</div>
				</div>
			}
			primaryText={automationText('wordsTimeoutsRemove')}
			primaryVariant="danger"
			onPrimary={remove}
			data-flx="soverix-automation.word-filter-timeouts.modal"
		/>
	);
}

/** The members who are timed out by the word filter now, with a button that ends it. */
export const WordFilterTimeouts: React.FC<{guildId: string; allowed: boolean}> = observer(({guildId, allowed}) => {
	useLingui();
	const {shown, error, loading, load, reload} = usePages(guildId, AutomationApi.timeouts, allowed);
	return (
		<div className={styles.test} data-flx="soverix-automation.word-filter-timeouts.section">
			<h3 className={styles.cardTitle} data-flx="soverix-automation.word-filter-timeouts.title">
				{shown?.total ? `${automationText('wordsTimeouts')} (${shown.total})` : automationText('wordsTimeouts')}
			</h3>
			<div className={styles.muted} data-flx="soverix-automation.word-filter-timeouts.note">
				{automationText(allowed ? 'wordsTimeoutsNote' : 'wordsTimeoutsLocked')}
			</div>
			{error && (
				<div className={styles.error} role="alert" data-flx="soverix-automation.word-filter-timeouts.error">
					{error}
				</div>
			)}
			{allowed && !shown && !error && <Spinner data-flx="soverix-automation.word-filter-timeouts.spinner" />}
			{shown?.total === 0 && (
				<div role="status" data-flx="soverix-automation.word-filter-timeouts.empty">
					{automationText('wordsTimeoutsEmpty')}
				</div>
			)}
			{shown?.members.map((member) => (
				<div key={member.user_id} className={styles.row} data-flx="soverix-automation.word-filter-timeouts.member">
					<div className={styles.word} data-flx="soverix-automation.word-filter-timeouts.name">
						{nameOf(member)}
						<div className={styles.muted} data-flx="soverix-automation.word-filter-timeouts.until">
							{`${automationText('wordsTimeoutsUntil')} ${getFormattedDateTime(member.until)}`}
						</div>
					</div>
					{member.removable && (
						<Button
							variant="secondary"
							small
							fitContent
							disabled={loading}
							aria-label={`${automationText('wordsTimeoutsRemove')}: ${nameOf(member)}`}
							onClick={() => ModalCommands.push(modal(() => removeTimeoutModal(guildId, member, reload)))}
							data-flx="soverix-automation.word-filter-timeouts.remove"
						>
							{automationText('wordsTimeoutsRemove')}
						</Button>
					)}
				</div>
			))}
			{shown && (
				<Pagination
					currentPage={shown.page}
					totalPages={shown.pages}
					visiblePageSlots={PAGE_SLOTS}
					onJumpToPage={(page) => void load(page)}
					disabled={loading}
					data-flx="soverix-automation.word-filter-timeouts.pages"
				/>
			)}
			{allowed && (
				<Button
					variant="secondary"
					small
					fitContent
					onClick={reload}
					submitting={loading}
					data-flx="soverix-automation.word-filter-timeouts.refresh"
				>
					{automationText('wordsWarningsRefresh')}
				</Button>
			)}
		</div>
	);
});
