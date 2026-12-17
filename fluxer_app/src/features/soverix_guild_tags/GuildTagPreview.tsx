// SPDX-License-Identifier: AGPL-3.0-or-later

import Guilds from '@app/features/guild/state/Guilds';
import {GuildTagCardView} from '@app/features/soverix_guild_tags/GuildTagCard';
import {GuildTagLabel} from '@app/features/soverix_guild_tags/GuildTagChip';
import {guildTagText} from '@app/features/soverix_guild_tags/GuildTagMessages';
import styles from '@app/features/soverix_guild_tags/GuildTags.module.css';
import {Avatar} from '@app/features/ui/components/Avatar';
import Users from '@app/features/user/state/Users';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import type {SoverixGuildTagPartial} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';
import {observer} from 'mobx-react-lite';
import type React from 'react';

interface GuildTagPreviewProps {
	guildId: string;
	tag: string;
	badge: SoverixGuildTagPartial['badge'];
	color: number;
}

/** Shows the unsaved tag next to the name of the user and on the community card. Sends nothing to the server. */
export const GuildTagPreview: React.FC<GuildTagPreviewProps> = observer(({guildId, tag, badge, color}) => {
	const user = Users.currentUser;
	const guild = Guilds.getGuild(guildId);
	const shown: SoverixGuildTagPartial = {guild_id: guildId, tag: tag || 'TAG', badge, color};
	return (
		<div className={styles.picker} data-flx="soverix-guild-tags.guild-tag-preview.preview">
			<div className={styles.pickerTitle} data-flx="soverix-guild-tags.guild-tag-preview.title">
				{guildTagText('preview')}
			</div>
			<div className={styles.previewArea} data-flx="soverix-guild-tags.guild-tag-preview.area">
				{user && (
					<div className={styles.row} data-flx="soverix-guild-tags.guild-tag-preview.user">
						<Avatar user={user} size={40} data-flx="soverix-guild-tags.guild-tag-preview.avatar" />
						<div className={styles.selectRow} data-flx="soverix-guild-tags.guild-tag-preview.name-row">
							<span className={styles.previewName} data-flx="soverix-guild-tags.guild-tag-preview.name">
								{NicknameUtils.getNickname(user, guildId)}
							</span>
							<span className={styles.chip} data-flx="soverix-guild-tags.guild-tag-preview.chip">
								<GuildTagLabel tag={shown} data-flx="soverix-guild-tags.guild-tag-preview.label" />
							</span>
						</div>
					</div>
				)}
				{guild && (
					<GuildTagCardView
						card={{
							tag: shown,
							guild: {
								id: guild.id,
								name: guild.name,
								icon: guild.icon,
								member_count: guild.memberCount,
								discoverable: false,
							},
						}}
						data-flx="soverix-guild-tags.guild-tag-preview.card"
					/>
				)}
			</div>
			<div className={styles.muted} data-flx="soverix-guild-tags.guild-tag-preview.note">
				{guildTagText('previewNote')}
			</div>
		</div>
	);
});
