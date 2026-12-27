// SPDX-License-Identifier: AGPL-3.0-or-later

import Authentication from '@app/features/auth/state/Authentication';
import Channels from '@app/features/channel/state/Channels';
import Guilds from '@app/features/guild/state/Guilds';
import type {Message} from '@app/features/messaging/models/MessagingMessage';
import {useRoleHierarchy} from '@app/features/permissions/hooks/useRoleHierarchy';
import AutomationAccess from '@app/features/soverix_automation/AutomationAccess';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {useCaseAccess} from '@app/features/soverix_automation/CaseAccess';
import {caseWarnModal} from '@app/features/soverix_automation/CaseWarnModal';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {MenuGroup} from '@app/features/ui/action_menu/MenuGroup';
import {MenuItem} from '@app/features/ui/action_menu/MenuItem';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import type {MenuGroupType, MenuItemType} from '@app/features/ui/menu_bottom_sheet/MenuBottomSheet';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import {MessageStates} from '@fluxer/constants/src/ChannelConstants';
import {useLingui} from '@lingui/react';
import {WarningIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

/** "Warn for this" in the menu of a message. Empty for everyone who cannot warn its author. For an observer. */
export function useCaseMessageMenu(message: Message, onClose: () => void): Array<MenuGroupType> {
	useLingui();
	const guildId = Channels.getChannel(message.channelId)?.guildId ?? null;
	const access = useCaseAccess(guildId);
	const {canManageTarget} = useRoleHierarchy(guildId ? Guilds.getGuild(guildId) : null);
	const {author} = message;
	if (!guildId || !AutomationAccess.caseLog || !access?.enabled || !access.warn) return [];
	if (message.state !== MessageStates.SENT || !message.isUserMessage() || message.isClientSystemMessage()) return [];
	if (message.webhookId || author.bot || author.system || author.id === Authentication.currentUserId) return [];
	if (!canManageTarget(author.id)) return [];
	const warn = () =>
		ModalCommands.pushAfterBottomSheetClose(
			onClose,
			caseWarnModal({
				guildId,
				userId: author.id,
				name: NicknameUtils.getNickname(author, guildId),
				message: {channel_id: message.channelId, message_id: message.id},
			}),
		);
	return [
		{
			items: [
				{
					id: 'soverix_warn_for_message',
					icon: <WarningIcon size={remFromPx(20)} data-flx="soverix-automation.case-message-menu.icon" />,
					label: automationText('casesWarnForMessage'),
					onClick: warn,
				},
			],
		},
	];
}

export const CaseMessageMenuGroup: React.FC<{message: Message; onClose: () => void}> = observer(
	({message, onClose}) => {
		const [group] = useCaseMessageMenu(message, onClose);
		if (!group) return null;
		return (
			<MenuGroup data-flx="soverix-automation.case-message-menu.group">
				{(group.items as Array<MenuItemType>).map(({id, icon, label, onClick}) => (
					<MenuItem key={id} icon={icon} onClick={onClick} data-flx="soverix-automation.case-message-menu.item">
						{label}
					</MenuItem>
				))}
			</MenuGroup>
		);
	},
);
