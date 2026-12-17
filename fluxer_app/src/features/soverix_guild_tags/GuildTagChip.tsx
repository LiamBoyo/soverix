// SPDX-License-Identifier: AGPL-3.0-or-later

import GuildTagAccess from '@app/features/soverix_guild_tags/GuildTagAccess';
import {GuildTagBadgeIcon} from '@app/features/soverix_guild_tags/GuildTagBadgeIcon';
import {GuildTagCard} from '@app/features/soverix_guild_tags/GuildTagCard';
import {guildTagText} from '@app/features/soverix_guild_tags/GuildTagMessages';
import styles from '@app/features/soverix_guild_tags/GuildTags.module.css';
import {Popout} from '@app/features/ui/popover/PopoverPopout';
import Users from '@app/features/user/state/Users';
import {isSoverixPixelBadge} from '@fluxer/constants/src/SoverixGuildTagConstants';
import type {SoverixGuildTagPartial} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect} from 'react';

export const GuildTagLabel: React.FC<{tag: Pick<SoverixGuildTagPartial, 'tag' | 'badge' | 'color'>}> = ({tag}) => (
	<>
		<GuildTagBadgeIcon
			badge={tag.badge}
			color={tag.color}
			size={isSoverixPixelBadge(tag.badge) ? '1rem' : undefined}
			data-flx="soverix-guild-tags.guild-tag-chip.badge"
		/>
		{tag.tag}
	</>
);

interface GuildTagChipProps {
	userId: string;
	/** Off where the chip sits inside another button, such as the member list. */
	interactive?: boolean;
}

/** The tag a user wears. Reads the live user, so old messages follow every change. */
export const GuildTagChip: React.FC<GuildTagChipProps> = observer(({userId, interactive = true}) => {
	const tag = Users.getUser(userId)?.soverixGuildTag ?? null;
	useEffect(() => {
		if (tag) GuildTagAccess.ensure();
	}, [tag]);
	if (!tag || !GuildTagAccess.enabled) return null;
	if (!interactive) {
		return (
			<span className={styles.chip} data-flx="soverix-guild-tags.guild-tag-chip.static">
				<GuildTagLabel tag={tag} data-flx="soverix-guild-tags.guild-tag-chip.static-label" />
			</span>
		);
	}
	return (
		<Popout
			position="bottom-start"
			render={({onClose}) => (
				<GuildTagCard guildId={tag.guild_id} onClose={onClose} data-flx="soverix-guild-tags.guild-tag-chip.card" />
			)}
			data-flx="soverix-guild-tags.guild-tag-chip.popout"
		>
			<button
				type="button"
				className={styles.chip}
				aria-label={`${tag.tag} – ${guildTagText('openCard')}`}
				data-flx="soverix-guild-tags.guild-tag-chip.button"
			>
				<GuildTagLabel tag={tag} data-flx="soverix-guild-tags.guild-tag-chip.label" />
			</button>
		</Popout>
	);
});
