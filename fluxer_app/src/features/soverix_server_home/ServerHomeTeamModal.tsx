// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import {ServerHomeApi, serverHomeErrorText} from '@app/features/soverix_server_home/ServerHomeApi';
import {serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import ServerHomes from '@app/features/soverix_server_home/ServerHomes';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';

async function leaveTeam(guildId: string): Promise<void> {
	try {
		ServerHomes.setHome(guildId, await ServerHomeApi.leaveTeam(guildId));
		ToastCommands.createToast({type: 'success', children: serverHomeText('teamLeft')});
	} catch (error) {
		ToastCommands.createToast({type: 'error', children: serverHomeErrorText(error)});
		void ServerHomes.ensureHome(guildId, 0);
	}
}

export const leaveTeamModal = (guildId: string) =>
	modal(() => (
		<ConfirmModal
			title={serverHomeText('teamLeave')}
			description={serverHomeText('teamLeaveNote')}
			primaryText={serverHomeText('teamLeave')}
			primaryVariant="danger"
			onPrimary={() => leaveTeam(guildId)}
			data-flx="soverix-server-home.server-home-team-modal.leave"
		/>
	));
