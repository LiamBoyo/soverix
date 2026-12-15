// SPDX-License-Identifier: AGPL-3.0-or-later

import {joinDiscoveryGuild} from '@app/features/discovery/commands/DiscoveryJoinCommands';
import {GuildIcon} from '@app/features/guild/components/popouts/GuildIcon';
import Guilds from '@app/features/guild/state/Guilds';
import * as NavigationCommands from '@app/features/navigation/commands/NavigationCommands';
import {GuildTagApi, guildTagErrorText} from '@app/features/soverix_guild_tags/GuildTagApi';
import {GuildTagBadgeIcon} from '@app/features/soverix_guild_tags/GuildTagBadgeIcon';
import {guildTagText} from '@app/features/soverix_guild_tags/GuildTagMessages';
import styles from '@app/features/soverix_guild_tags/GuildTags.module.css';
import {Button} from '@app/features/ui/button/Button';
import {Spinner} from '@app/features/ui/components/Spinner';
import type {SoverixGuildTagCardResponse} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';
import {i18n} from '@lingui/core';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useState} from 'react';

interface GuildTagCardProps {
	guildId: string;
	onClose: () => void;
}

/** Small public card of the community behind a tag. Join only shows for communities in Explore. */
export const GuildTagCard: React.FC<GuildTagCardProps> = observer(({guildId, onClose}) => {
	const [card, setCard] = useState<SoverixGuildTagCardResponse | null>(null);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		let active = true;
		GuildTagApi.card(guildId).then(
			(loaded) => active && setCard(loaded),
			(failure) => active && setError(guildTagErrorText(failure)),
		);
		return () => {
			active = false;
		};
	}, [guildId]);
	const joined = Guilds.getGuild(guildId);
	const isMember = Boolean(joined && !joined.visiting);
	return (
		<div className={styles.card} data-flx="soverix-guild-tags.guild-tag-card.card">
			{error && (
				<div role="alert" data-flx="soverix-guild-tags.guild-tag-card.error">
					{error}
				</div>
			)}
			{!card && !error && <Spinner data-flx="soverix-guild-tags.guild-tag-card.spinner" />}
			{card && (
				<>
					<div className={styles.row} data-flx="soverix-guild-tags.guild-tag-card.row">
						<GuildIcon
							id={card.guild.id}
							name={card.guild.name}
							icon={card.guild.icon}
							sizePx={48}
							data-flx="soverix-guild-tags.guild-tag-card.guild-icon"
						/>
						<div className={styles.cardText} data-flx="soverix-guild-tags.guild-tag-card.text">
							<div className={styles.name} data-flx="soverix-guild-tags.guild-tag-card.name">
								{card.guild.name}
							</div>
							<div className={styles.muted} data-flx="soverix-guild-tags.guild-tag-card.members">
								{guildTagText('members')} {card.guild.member_count.toLocaleString(i18n.locale)}
							</div>
							<div className={styles.muted} data-flx="soverix-guild-tags.guild-tag-card.tag">
								<GuildTagBadgeIcon
									badge={card.tag.badge}
									color={card.tag.color}
									data-flx="soverix-guild-tags.guild-tag-card.badge"
								/>{' '}
								{card.tag.tag}
							</div>
						</div>
					</div>
					{(isMember || card.guild.discoverable) && (
						<Button
							onClick={() => {
								onClose();
								if (isMember) NavigationCommands.selectGuild(guildId);
								else void joinDiscoveryGuild(guildId);
							}}
							data-flx="soverix-guild-tags.guild-tag-card.button"
						>
							{guildTagText(isMember ? 'open' : 'join')}
						</Button>
					)}
				</>
			)}
		</div>
	);
});
