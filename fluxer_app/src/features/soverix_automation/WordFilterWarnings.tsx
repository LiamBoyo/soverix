// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_automation/Automation.module.css';
import {AutomationApi, automationErrorText} from '@app/features/soverix_automation/AutomationApi';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {warningLines, warningsResetModal} from '@app/features/soverix_automation/WordFilterWarningsReset';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {Pagination} from '@app/features/ui/components/Pagination';
import {Spinner} from '@app/features/ui/components/Spinner';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import {formatUserTag} from '@app/features/user/utils/UserTagUtils';
import type {
	SoverixWordFilterWarnedMember,
	SoverixWordFilterWarningsPage,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useRef, useState} from 'react';

const PAGE_SLOTS = 7;

const nameOf = ({user, user_id}: SoverixWordFilterWarnedMember) => {
	if (!user) return `${automationText('wordsWarningsUnknown')} (${user_id})`;
	const tag = NicknameUtils.formatTagForStreamerMode(formatUserTag(user));
	return `${NicknameUtils.getDisplayName(user)} (${tag})`;
};

/** The members whose warnings still count, with a reset for each. */
export const WordFilterWarnings: React.FC<{guildId: string; allowed: boolean}> = observer(({guildId, allowed}) => {
	useLingui();
	const [shown, setShown] = useState<SoverixWordFilterWarningsPage | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	// Only the answer to the last question counts.
	const question = useRef(0);
	const load = useCallback(
		async (page: number) => {
			const current = ++question.current;
			setLoading(true);
			try {
				const loaded = await AutomationApi.warnings(guildId, page);
				if (question.current !== current) return;
				setShown(loaded);
				setError(null);
			} catch (failure) {
				if (question.current === current) setError(automationErrorText(failure));
			} finally {
				if (question.current === current) setLoading(false);
			}
		},
		[guildId],
	);
	useEffect(() => {
		if (allowed) void load(1);
		return () => {
			question.current++;
		};
	}, [allowed, load]);
	const reload = () => void load(shown?.page ?? 1);
	return (
		<div className={styles.test} data-flx="soverix-automation.word-filter-warnings.section">
			<h3 className={styles.cardTitle} data-flx="soverix-automation.word-filter-warnings.title">
				{shown?.total ? `${automationText('wordsWarnings')} (${shown.total})` : automationText('wordsWarnings')}
			</h3>
			<div className={styles.muted} data-flx="soverix-automation.word-filter-warnings.note">
				{automationText(allowed ? 'wordsWarningsNote' : 'wordsWarningsLocked')}
			</div>
			{error && (
				<div className={styles.error} role="alert" data-flx="soverix-automation.word-filter-warnings.error">
					{error}
				</div>
			)}
			{allowed && !shown && !error && <Spinner data-flx="soverix-automation.word-filter-warnings.spinner" />}
			{shown?.total === 0 && (
				<div role="status" data-flx="soverix-automation.word-filter-warnings.empty">
					{automationText('wordsWarningsEmpty')}
				</div>
			)}
			{shown?.members.map((member) => (
				<div key={member.user_id} className={styles.row} data-flx="soverix-automation.word-filter-warnings.member">
					<div className={styles.word} data-flx="soverix-automation.word-filter-warnings.name">
						{nameOf(member)}
						{warningLines(member).map((line) => (
							<div key={line} className={styles.muted} data-flx="soverix-automation.word-filter-warnings.line">
								{line}
							</div>
						))}
					</div>
					<Button
						variant="secondary"
						small
						fitContent
						disabled={loading}
						aria-label={`${automationText('wordsReset')}: ${nameOf(member)}`}
						onClick={() =>
							ModalCommands.push(
								modal(() =>
									warningsResetModal({
										guildId,
										userId: member.user_id,
										name: nameOf(member),
										warnings: member,
										onReset: reload,
									}),
								),
							)
						}
						data-flx="soverix-automation.word-filter-warnings.reset"
					>
						{automationText('wordsReset')}
					</Button>
				</div>
			))}
			{shown && (
				<Pagination
					currentPage={shown.page}
					totalPages={shown.pages}
					visiblePageSlots={PAGE_SLOTS}
					onJumpToPage={(page) => void load(page)}
					disabled={loading}
					data-flx="soverix-automation.word-filter-warnings.pages"
				/>
			)}
			{allowed && (
				<Button
					variant="secondary"
					small
					fitContent
					onClick={reload}
					submitting={loading}
					data-flx="soverix-automation.word-filter-warnings.refresh"
				>
					{automationText('wordsWarningsRefresh')}
				</Button>
			)}
		</div>
	);
});
