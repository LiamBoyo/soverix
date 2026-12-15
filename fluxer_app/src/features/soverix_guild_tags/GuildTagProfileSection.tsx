// SPDX-License-Identifier: AGPL-3.0-or-later

import {SettingsSection} from '@app/features/app/components/dialogs/shared/SettingsSection';
import Guilds from '@app/features/guild/state/Guilds';
import GuildTagAccess from '@app/features/soverix_guild_tags/GuildTagAccess';
import {GuildTagApi, guildTagErrorText} from '@app/features/soverix_guild_tags/GuildTagApi';
import {GuildTagLabel} from '@app/features/soverix_guild_tags/GuildTagChip';
import {guildTagText} from '@app/features/soverix_guild_tags/GuildTagMessages';
import styles from '@app/features/soverix_guild_tags/GuildTags.module.css';
import type {SoverixOwnGuildTagResponse} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';
import {useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useState} from 'react';

/** Lets the user pick which community's tag to wear. Takes effect at once. */
export const GuildTagProfileSection: React.FC = observer(() => {
	useLingui();
	const {enabled} = GuildTagAccess;
	const [own, setOwn] = useState<SoverixOwnGuildTagResponse | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	useEffect(() => {
		GuildTagAccess.ensure();
		if (!enabled) return;
		let active = true;
		GuildTagApi.own().then(
			(loaded) => active && setOwn(loaded),
			(failure) => active && setError(guildTagErrorText(failure)),
		);
		return () => {
			active = false;
		};
	}, [enabled]);
	if (!enabled) return null;
	const select = async (guildId: string | null) => {
		setSaving(true);
		setError(null);
		try {
			setOwn(await GuildTagApi.select(guildId));
		} catch (failure) {
			setError(guildTagErrorText(failure));
		} finally {
			setSaving(false);
		}
	};
	const selected = own?.options.find((option) => option.guild_id === own.selected_guild_id) ?? null;
	return (
		<SettingsSection
			id="soverix-guild-tag"
			title={guildTagText('profileTitle')}
			description={guildTagText('profileDescription')}
			data-flx="soverix-guild-tags.guild-tag-profile-section.section"
		>
			{own && own.options.length === 0 && (
				<div className={styles.muted} data-flx="soverix-guild-tags.guild-tag-profile-section.empty">
					{guildTagText('noOptions')}
				</div>
			)}
			{own && own.options.length > 0 && (
				<div
					className={styles.options}
					role="radiogroup"
					aria-label={guildTagText('profileTitle')}
					data-flx="soverix-guild-tags.guild-tag-profile-section.options"
				>
					<button
						type="button"
						role="radio"
						aria-checked={selected === null}
						className={styles.option}
						disabled={saving}
						onClick={() => void select(null)}
						data-flx="soverix-guild-tags.guild-tag-profile-section.none"
					>
						{guildTagText('none')}
					</button>
					{own.options.map((option) => (
						<button
							key={option.guild_id}
							type="button"
							role="radio"
							aria-checked={option === selected}
							className={styles.option}
							disabled={saving}
							onClick={() => void select(option.guild_id)}
							data-flx="soverix-guild-tags.guild-tag-profile-section.option"
						>
							<GuildTagLabel tag={option} data-flx="soverix-guild-tags.guild-tag-profile-section.option-label" />
							<span className={styles.muted} data-flx="soverix-guild-tags.guild-tag-profile-section.option-guild">
								{Guilds.getGuild(option.guild_id)?.name}
							</span>
						</button>
					))}
				</div>
			)}
			{error && (
				<div className={styles.error} role="alert" data-flx="soverix-guild-tags.guild-tag-profile-section.error">
					{error}
				</div>
			)}
		</SettingsSection>
	);
});
