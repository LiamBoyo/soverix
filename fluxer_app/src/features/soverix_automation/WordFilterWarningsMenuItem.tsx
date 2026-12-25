// SPDX-License-Identifier: AGPL-3.0-or-later

import {useWordFilterMemberWarnings} from '@app/features/soverix_automation/WordFilterWarningsReset';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {MenuGroup} from '@app/features/ui/action_menu/MenuGroup';
import {MenuItem} from '@app/features/ui/action_menu/MenuItem';
import type {User} from '@app/features/user/models/User';
import {useLingui} from '@lingui/react';
import {ShieldWarningIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

interface WordFilterWarningsMenuItemProps {
	guildId: string;
	user: User;
	onClose: () => void;
}

/** A group of its own in the context menu of a member, only when there is a warning. */
export const WordFilterWarningsMenuItem: React.FC<WordFilterWarningsMenuItemProps> = observer(
	({guildId, user, onClose}) => {
		useLingui();
		const warnings = useWordFilterMemberWarnings(guildId, user);
		if (!warnings) return null;
		return (
			<MenuGroup data-flx="soverix-automation.word-filter-warnings-menu-item.group">
				<MenuItem
					icon={
						<ShieldWarningIcon size={remFromPx(16)} data-flx="soverix-automation.word-filter-warnings-menu-item.icon" />
					}
					onClick={() => warnings.open(onClose)}
					data-flx="soverix-automation.word-filter-warnings-menu-item.open"
				>
					{warnings.label}
				</MenuItem>
			</MenuGroup>
		);
	},
);
