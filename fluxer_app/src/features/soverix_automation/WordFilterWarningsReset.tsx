// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import GuildMembers from '@app/features/member/state/GuildMembers';
import Permission from '@app/features/permissions/state/Permission';
import {Logger} from '@app/features/platform/utils/AppLogger';
import styles from '@app/features/soverix_automation/Automation.module.css';
import AutomationAccess from '@app/features/soverix_automation/AutomationAccess';
import {AutomationApi, automationErrorText} from '@app/features/soverix_automation/AutomationApi';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import type {User} from '@app/features/user/models/User';
import {getFormattedDateTime} from '@app/features/user/utils/DateFormatting';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import type {SoverixWordFilterMemberWarnings} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import type React from 'react';
import {useEffect, useState} from 'react';

const logger = new Logger('WordFilterWarnings');

/** The count, the last one, and when they end. */
export function warningLines(warnings: SoverixWordFilterMemberWarnings): Array<string> {
	const {count, last_at, next_expires_at, expires_at} = warnings;
	const line = (key: Parameters<typeof automationText>[0], time: string | null) =>
		time ? [`${automationText(key)} ${getFormattedDateTime(time)}`] : [];
	return [
		`${automationText('wordsWarningsCount')} ${count}`,
		...line('wordsWarningsLast', last_at),
		...(count > 1 ? line('wordsWarningsNext', next_expires_at) : []),
		...line(count > 1 ? 'wordsWarningsEnd' : 'wordsWarningsEndOne', expires_at),
	];
}

interface ResetTarget {
	guildId: string;
	userId: string;
	name: string;
	warnings: SoverixWordFilterMemberWarnings;
	onReset?: () => void;
}

/** What the member has, what a reset does not do, and the button for it. */
export function warningsResetModal({guildId, userId, name, warnings, onReset}: ResetTarget): React.ReactElement {
	const isTimedOut = GuildMembers.getMember(guildId, userId)?.isTimedOut() ?? false;
	const reset = async () => {
		try {
			await AutomationApi.resetWarnings(guildId, userId);
			ToastCommands.createToast({type: 'success', children: automationText('wordsResetDone')});
			onReset?.();
		} catch (error) {
			logger.error('Could not reset the warnings', error);
			ToastCommands.createToast({type: 'error', children: automationErrorText(error)});
		}
	};
	return (
		<ConfirmModal
			title={automationText('wordsResetTitle')}
			description={
				<div className={styles.section} data-flx="soverix-automation.word-filter-warnings-reset.description">
					<div data-flx="soverix-automation.word-filter-warnings-reset.member">
						<strong data-flx="soverix-automation.word-filter-warnings-reset.name">{name}</strong>
						{warningLines(warnings).map((line) => (
							<div key={line} data-flx="soverix-automation.word-filter-warnings-reset.line">
								{line}
							</div>
						))}
					</div>
					{isTimedOut && (
						<div
							className={styles.notice}
							role="note"
							data-flx="soverix-automation.word-filter-warnings-reset.timed-out"
						>
							{automationText('wordsResetTimedOut')}
						</div>
					)}
					<div data-flx="soverix-automation.word-filter-warnings-reset.note">{automationText('wordsResetNote')}</div>
				</div>
			}
			primaryText={automationText('wordsReset')}
			primaryVariant="danger"
			onPrimary={reset}
			data-flx="soverix-automation.word-filter-warnings-reset.modal"
		/>
	);
}

/**
 * For the menu of a member. Asks the API once, when the menu opens. Null while it is not known that there is a warning,
 * and for everyone who may not see it.
 */
export function useWordFilterMemberWarnings(
	guildId: string,
	user: User,
): {label: string; open: (onClose: () => void) => void} | null {
	const [warnings, setWarnings] = useState<SoverixWordFilterMemberWarnings | null>(null);
	const visible =
		(AutomationAccess.wordFilter || AutomationAccess.protection) &&
		!user.bot &&
		!user.system &&
		Permission.can(Permissions.MODERATE_MEMBERS, {guildId});
	useEffect(() => AutomationAccess.ensure(), []);
	useEffect(() => {
		setWarnings(null);
		if (!visible) return;
		let active = true;
		AutomationApi.memberWarnings(guildId, user.id).then(
			(loaded) => active && setWarnings(loaded),
			(error) => logger.warn('Could not load the warnings of a member', error),
		);
		return () => {
			active = false;
		};
	}, [guildId, user.id, visible]);
	if (!visible || !warnings || warnings.count === 0) return null;
	return {
		label: `${automationText('wordsWarningsMenu')} (${warnings.count})`,
		open: (onClose) =>
			ModalCommands.pushAfterBottomSheetClose(
				onClose,
				modal(() =>
					warningsResetModal({guildId, userId: user.id, name: NicknameUtils.getNickname(user, guildId), warnings}),
				),
			),
	};
}
