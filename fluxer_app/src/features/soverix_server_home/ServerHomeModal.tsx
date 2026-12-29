// SPDX-License-Identifier: AGPL-3.0-or-later

import * as Modal from '@app/features/app/components/dialogs/Modal';
import Navigation from '@app/features/navigation/state/Navigation';
import {ServerHomeContent} from '@app/features/soverix_server_home/ServerHomeContent';
import {serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import ServerHomes from '@app/features/soverix_server_home/ServerHomes';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {useLingui} from '@lingui/react';
import {reaction} from 'mobx';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect} from 'react';

const MODAL_KEY = 'soverix-server-home';
const close = () => ModalCommands.popWithKey(MODAL_KEY);

/** Mobile has no room for a page next to the channel list, so it opens over it. */
const ServerHomeModal: React.FC<{guildId: string}> = observer(({guildId}) => {
	useLingui();
	useEffect(() => {
		ServerHomes.setOpenModalGuildId(guildId);
		// A channel link in the notice leads away too.
		const stop = reaction(
			() => `${Navigation.guildId}/${Navigation.channelId}`,
			() => Navigation.channelId && close(),
		);
		return () => {
			stop();
			ServerHomes.setOpenModalGuildId(null);
		};
	}, [guildId]);
	return (
		<Modal.Root size="medium" data-flx="soverix-server-home.server-home-modal.root">
			<Modal.Header title={serverHomeText('navLabel')} data-flx="soverix-server-home.server-home-modal.header" />
			<Modal.Content data-flx="soverix-server-home.server-home-modal.content">
				<Modal.ContentLayout data-flx="soverix-server-home.server-home-modal.layout">
					<ServerHomeContent guildId={guildId} onLeave={close} data-flx="soverix-server-home.server-home-modal.home" />
				</Modal.ContentLayout>
			</Modal.Content>
		</Modal.Root>
	);
});

export function openServerHomeModal(guildId: string): void {
	ModalCommands.pushWithKey(
		modal(() => <ServerHomeModal guildId={guildId} data-flx="soverix-server-home.open-server-home-modal.modal" />),
		MODAL_KEY,
	);
}
