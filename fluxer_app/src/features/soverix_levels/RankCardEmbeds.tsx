// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Channel} from '@app/features/channel/models/Channel';
import type {Message} from '@app/features/messaging/models/MessagingMessage';
import {extractEmbeddableCodeLinkContent} from '@app/features/messaging/utils/EmbeddableCodeLinkContent';
import LevelAccess from '@app/features/soverix_levels/LevelAccess';
import {findRankLinks, RankCard} from '@app/features/soverix_levels/RankCard';
import {FLUXERBOT_ID} from '@fluxer/constants/src/AppConstants';
import {MessageTypes} from '@fluxer/constants/src/ChannelConstants';
import {observer} from 'mobx-react-lite';
import {useMemo} from 'react';

/**
 * Live rank cards under a message for its soverix://rank/<id> links (not in spoilers or code). The local /rank answer
 * (a client system message only its author sees) also gets a Share button. Older clients show the plain link.
 */
export const RankCardEmbeds = observer(({message, channel}: {message: Message; channel?: Channel | null}) => {
	const enabled = LevelAccess.enabled;
	const userIds = useMemo(() => {
		if (!message.content.includes('://rank/')) return [];
		const links = extractEmbeddableCodeLinkContent(message.content).filter((link) => !link.inSpoiler);
		return findRankLinks(links.map((link) => link.url).join(' '));
	}, [message.content]);
	if (!enabled || userIds.length === 0) return null;
	const isOwnRankAnswer = message.type === MessageTypes.CLIENT_SYSTEM && message.author.id === FLUXERBOT_ID;
	return (
		<>
			{userIds.map((userId) => (
				<RankCard
					key={userId}
					userId={userId}
					shareChannelId={isOwnRankAnswer ? message.channelId : undefined}
					guildId={channel?.guildId}
					data-flx="soverix-levels.rank-card-embeds.rank-card"
				/>
			))}
		</>
	);
});
