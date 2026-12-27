// SPDX-License-Identifier: AGPL-3.0-or-later

import Authentication from '@app/features/auth/state/Authentication';
import Guilds from '@app/features/guild/state/Guilds';
import {useRoleHierarchy} from '@app/features/permissions/hooks/useRoleHierarchy';
import AutomationAccess from '@app/features/soverix_automation/AutomationAccess';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {useCaseAccess} from '@app/features/soverix_automation/CaseAccess';
import {CaseHistoryModal} from '@app/features/soverix_automation/CaseHistoryModal';
import {caseWarnModal} from '@app/features/soverix_automation/CaseWarnModal';
import {useWordFilterMemberWarnings} from '@app/features/soverix_automation/WordFilterWarningsReset';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {MenuGroup} from '@app/features/ui/action_menu/MenuGroup';
import {MenuItem} from '@app/features/ui/action_menu/MenuItem';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import type {User} from '@app/features/user/models/User';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import {useLingui} from '@lingui/react';
import {ClockCounterClockwiseIcon, type Icon, ShieldWarningIcon, WarningIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

export interface CaseMenuEntry {
	id: 'history' | 'warn' | 'warnings';
	icon: Icon;
	label: string;
	open: (onClose: () => void) => void;
}

/** What the reader may do with the warnings and cases of a member. Empty for everyone without access. */
export function useCaseMenu(guildId: string, user: User): Array<CaseMenuEntry> {
	useLingui();
	const access = useCaseAccess(guildId);
	const warnings = useWordFilterMemberWarnings(guildId, user, access);
	const {canManageTarget} = useRoleHierarchy(Guilds.getGuild(guildId));
	if (!access || user.system) return [];
	const name = NicknameUtils.getNickname(user, guildId);
	const canWarn = !user.bot && user.id !== Authentication.currentUserId && canManageTarget(user.id);
	const opener = (render: () => ReturnType<typeof modal>) => (onClose: () => void) =>
		ModalCommands.pushAfterBottomSheetClose(onClose, render());
	const entries: Array<CaseMenuEntry> = [];
	const active = warnings
		? ` (${warnings.count} ${automationText(warnings.count === 1 ? 'casesActiveOne' : 'casesActiveMany')})`
		: '';
	const hasHistory = AutomationAccess.caseLog && access.view;
	if (hasHistory) {
		entries.push({
			id: 'history',
			icon: ClockCounterClockwiseIcon,
			label: `${automationText('casesHistory')}${active}`,
			open: opener(() =>
				modal(() => (
					<CaseHistoryModal
						guildId={guildId}
						userId={user.id}
						name={name}
						canWarn={canWarn}
						data-flx="soverix-automation.case-menu.history"
					/>
				)),
			),
		});
	}
	if (AutomationAccess.caseLog && access.enabled && access.warn && canWarn) {
		entries.push({
			id: 'warn',
			icon: WarningIcon,
			label: automationText('casesWarn'),
			open: opener(() => caseWarnModal({guildId, userId: user.id, name})),
		});
	}
	// The history shows the active warnings too. Without a case log this is the only way to them.
	if (warnings && !hasHistory) {
		entries.push({
			id: 'warnings',
			icon: ShieldWarningIcon,
			label: `${automationText('wordsWarningsMenu')} (${warnings.count})`,
			open: opener(warnings.modal),
		});
	}
	return entries;
}

interface CaseMenuGroupProps {
	guildId: string;
	user: User;
	onClose: () => void;
}

/** A group of its own in the context menu of a member, only for those with access. */
export const CaseMenuGroup: React.FC<CaseMenuGroupProps> = observer(({guildId, user, onClose}) => {
	const entries = useCaseMenu(guildId, user);
	if (entries.length === 0) return null;
	return (
		<MenuGroup data-flx="soverix-automation.case-menu.group">
			{entries.map(({id, icon: EntryIcon, label, open}) => (
				<MenuItem
					key={id}
					icon={<EntryIcon size={remFromPx(16)} data-flx="soverix-automation.case-menu.icon" />}
					onClick={() => open(onClose)}
					data-flx="soverix-automation.case-menu.open"
				>
					{label}
				</MenuItem>
			))}
		</MenuGroup>
	);
});
