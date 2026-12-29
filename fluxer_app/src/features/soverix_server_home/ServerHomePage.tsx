// SPDX-License-Identifier: AGPL-3.0-or-later

import {ChannelHeader} from '@app/features/channel/components/ChannelHeader';
import {ChannelPageHeaderTitle} from '@app/features/channel/components/ChannelPageHeaderTitle';
import {ChannelViewScaffold} from '@app/features/channel/components/channel_view/ChannelViewScaffold';
import Guilds from '@app/features/guild/state/Guilds';
import styles from '@app/features/soverix_server_home/ServerHome.module.css';
import {ServerHomeContent} from '@app/features/soverix_server_home/ServerHomeContent';
import {serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import {Scroller} from '@app/features/ui/components/Scroller';
import {useFluxerDocumentTitle} from '@app/features/window/hooks/useFluxerDocumentTitle';
import {useLingui} from '@lingui/react';
import {HouseIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useMemo} from 'react';

export const ServerHomePage: React.FC<{guildId: string}> = observer(function ServerHomePage({guildId}) {
	useLingui();
	const label = serverHomeText('navLabel');
	const guildName = Guilds.getGuild(guildId)?.name;
	useFluxerDocumentTitle(useMemo(() => [label, guildName], [label, guildName]));
	return (
		<ChannelViewScaffold
			header={
				<ChannelHeader
					leftContent={
						<ChannelPageHeaderTitle
							icon={HouseIcon}
							label={label}
							data-flx="soverix-server-home.server-home-page.header-title"
						/>
					}
					showMembersToggle={false}
					showPins={false}
					data-flx="soverix-server-home.server-home-page.channel-header"
				/>
			}
			chatArea={
				<Scroller className={styles.scroller} key={guildId} data-flx="soverix-server-home.server-home-page.scroller">
					<ServerHomeContent guildId={guildId} data-flx="soverix-server-home.server-home-page.content" />
				</Scroller>
			}
			data-flx="soverix-server-home.server-home-page.scaffold"
		/>
	);
});
