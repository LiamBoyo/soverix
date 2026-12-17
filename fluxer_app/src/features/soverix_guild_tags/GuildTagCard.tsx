// SPDX-License-Identifier: AGPL-3.0-or-later

import {joinDiscoveryGuild} from '@app/features/discovery/commands/DiscoveryJoinCommands';
import {GuildIcon} from '@app/features/guild/components/popouts/GuildIcon';
import Guilds from '@app/features/guild/state/Guilds';
import * as NavigationCommands from '@app/features/navigation/commands/NavigationCommands';
import {GuildTagApi, guildTagErrorText} from '@app/features/soverix_guild_tags/GuildTagApi';
import {GuildTagBadgeIcon, guildTagColor} from '@app/features/soverix_guild_tags/GuildTagBadgeIcon';
import {guildTagText} from '@app/features/soverix_guild_tags/GuildTagMessages';
import styles from '@app/features/soverix_guild_tags/GuildTags.module.css';
import {Button} from '@app/features/ui/button/Button';
import {Spinner} from '@app/features/ui/components/Spinner';
import type {SoverixGuildTagCardResponse} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';
import {i18n} from '@lingui/core';
import {UsersIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useState} from 'react';

/** The look of the card. Also the preview in the community settings. */
export const GuildTagCardView: React.FC<{card: SoverixGuildTagCardResponse; children?: React.ReactNode}> = ({
	card,
	children,
}) => {
	const {tag, guild} = card;
	const colorVars = {'--guild-tag-color': guildTagColor(tag.color)} as React.CSSProperties;
	return (
		<div className={styles.card} style={colorVars} data-flx="soverix-guild-tags.guild-tag-card.card">
			<div className={styles.cardBanner} aria-hidden="true" data-flx="soverix-guild-tags.guild-tag-card.banner">
				<div className={styles.cardBannerBadge} data-flx="soverix-guild-tags.guild-tag-card.banner-badge">
					<GuildTagBadgeIcon
						badge={tag.badge}
						color={tag.color}
						size="5.5rem"
						data-flx="soverix-guild-tags.guild-tag-card.banner-badge-icon"
					/>
				</div>
			</div>
			<div className={styles.cardBody} data-flx="soverix-guild-tags.guild-tag-card.body">
				<GuildIcon
					id={guild.id}
					name={guild.name}
					icon={guild.icon}
					sizePx={56}
					className={styles.cardIcon}
					data-flx="soverix-guild-tags.guild-tag-card.guild-icon"
				/>
				<div data-flx="soverix-guild-tags.guild-tag-card.text">
					<div className={styles.cardName} data-flx="soverix-guild-tags.guild-tag-card.name">
						{guild.name}
					</div>
					<div className={styles.cardMeta} data-flx="soverix-guild-tags.guild-tag-card.meta">
						<span className={styles.cardTag} data-flx="soverix-guild-tags.guild-tag-card.tag">
							<GuildTagBadgeIcon
								badge={tag.badge}
								color={tag.color}
								data-flx="soverix-guild-tags.guild-tag-card.badge"
							/>
							{tag.tag}
						</span>
						<span className={styles.cardMembers} data-flx="soverix-guild-tags.guild-tag-card.members">
							<UsersIcon
								size="1em"
								weight="fill"
								aria-hidden="true"
								data-flx="soverix-guild-tags.guild-tag-card.members-icon"
							/>
							{guildTagText('members')} {guild.member_count.toLocaleString(i18n.locale)}
						</span>
					</div>
				</div>
				{children}
			</div>
		</div>
	);
};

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
	if (!card) {
		return (
			<div className={styles.card} data-flx="soverix-guild-tags.guild-tag-card.card-pending">
				<div
					className={styles.cardStatus}
					role={error ? 'alert' : undefined}
					data-flx="soverix-guild-tags.guild-tag-card.status"
				>
					{error ?? <Spinner data-flx="soverix-guild-tags.guild-tag-card.spinner" />}
				</div>
			</div>
		);
	}
	return (
		<GuildTagCardView card={card} data-flx="soverix-guild-tags.guild-tag-card.view">
			{(isMember || card.guild.discoverable) && (
				<Button
					small
					fitContainer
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
		</GuildTagCardView>
	);
});
