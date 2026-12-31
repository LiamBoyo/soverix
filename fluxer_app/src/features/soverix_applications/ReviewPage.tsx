// SPDX-License-Identifier: AGPL-3.0-or-later

import {ChannelHeader} from '@app/features/channel/components/ChannelHeader';
import {ChannelPageHeaderTitle} from '@app/features/channel/components/ChannelPageHeaderTitle';
import {ChannelViewScaffold} from '@app/features/channel/components/channel_view/ChannelViewScaffold';
import Guilds from '@app/features/guild/state/Guilds';
import {applicationText} from '@app/features/soverix_applications/ApplicationMessages';
import {ReviewList} from '@app/features/soverix_applications/ReviewList';
import styles from '@app/features/soverix_server_home/ServerHome.module.css';
import {Scroller} from '@app/features/ui/components/Scroller';
import {useFluxerDocumentTitle} from '@app/features/window/hooks/useFluxerDocumentTitle';
import {useLingui} from '@lingui/react';
import {ClipboardTextIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useMemo} from 'react';

export const ReviewPage: React.FC<{guildId: string}> = observer(function ReviewPage({guildId}) {
	useLingui();
	const label = applicationText('navLabel');
	const guildName = Guilds.getGuild(guildId)?.name;
	useFluxerDocumentTitle(useMemo(() => [label, guildName], [label, guildName]));
	return (
		<ChannelViewScaffold
			header={
				<ChannelHeader
					leftContent={
						<ChannelPageHeaderTitle
							icon={ClipboardTextIcon}
							label={label}
							data-flx="soverix-applications.review-page.header-title"
						/>
					}
					showMembersToggle={false}
					showPins={false}
					data-flx="soverix-applications.review-page.channel-header"
				/>
			}
			chatArea={
				<Scroller className={styles.scroller} key={guildId} data-flx="soverix-applications.review-page.scroller">
					<div className={styles.inner} data-flx="soverix-applications.review-page.inner">
						<ReviewList guildId={guildId} data-flx="soverix-applications.review-page.list" />
					</div>
				</Scroller>
			}
			data-flx="soverix-applications.review-page.scaffold"
		/>
	);
});
