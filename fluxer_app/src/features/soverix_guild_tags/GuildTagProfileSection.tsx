// SPDX-License-Identifier: AGPL-3.0-or-later

import {SettingsSection} from '@app/features/app/components/dialogs/shared/SettingsSection';
import {GuildIcon} from '@app/features/guild/components/popouts/GuildIcon';
import Guilds from '@app/features/guild/state/Guilds';
import GuildTagAccess from '@app/features/soverix_guild_tags/GuildTagAccess';
import {GuildTagApi, guildTagErrorText} from '@app/features/soverix_guild_tags/GuildTagApi';
import {GuildTagLabel} from '@app/features/soverix_guild_tags/GuildTagChip';
import {guildTagText} from '@app/features/soverix_guild_tags/GuildTagMessages';
import styles from '@app/features/soverix_guild_tags/GuildTags.module.css';
import {Combobox, type ComboboxOption} from '@app/features/ui/components/form/FormCombobox';
import type {
	SoverixGuildTagPartial,
	SoverixOwnGuildTagResponse,
} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useState} from 'react';

const NO_TAG = '';
const SEARCH_FROM = 8;

interface TagOption extends ComboboxOption {
	tag: SoverixGuildTagPartial | null;
}

const TagOptionRow: React.FC<{option: TagOption}> = observer(({option: {tag, label}}) => {
	if (!tag) return <span data-flx="soverix-guild-tags.guild-tag-profile-section.none">{label}</span>;
	const guild = Guilds.getGuild(tag.guild_id);
	return (
		<span className={styles.selectRow} data-flx="soverix-guild-tags.guild-tag-profile-section.option">
			{guild && (
				<GuildIcon
					id={guild.id}
					name={guild.name}
					icon={guild.icon}
					sizePx={24}
					data-flx="soverix-guild-tags.guild-tag-profile-section.option-icon"
				/>
			)}
			<span className={styles.selectName} data-flx="soverix-guild-tags.guild-tag-profile-section.option-guild">
				{guild?.name}
			</span>
			<span className={styles.chip} data-flx="soverix-guild-tags.guild-tag-profile-section.option-tag">
				<GuildTagLabel tag={tag} data-flx="soverix-guild-tags.guild-tag-profile-section.option-label" />
			</span>
		</span>
	);
});

const renderTagOption = (option: TagOption | null) =>
	option && <TagOptionRow option={option} data-flx="soverix-guild-tags.guild-tag-profile-section.option-row" />;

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
				<Combobox<string, TagOption>
					aria-label={guildTagText('profileTitle')}
					value={selected?.guild_id ?? NO_TAG}
					options={[
						{value: NO_TAG, label: guildTagText('none'), tag: null},
						...own.options.map((tag): TagOption => {
							const name = Guilds.getGuild(tag.guild_id)?.name;
							return {value: tag.guild_id, label: name ? `${name} (${tag.tag})` : tag.tag, tag};
						}),
					]}
					onChange={(guildId) => {
						if (guildId !== (selected?.guild_id ?? NO_TAG)) void select(guildId || null);
					}}
					disabled={saving}
					isSearchable={own.options.length > SEARCH_FROM}
					renderOption={renderTagOption}
					renderValue={renderTagOption}
					data-flx="soverix-guild-tags.guild-tag-profile-section.select"
				/>
			)}
			{error && (
				<div className={styles.error} role="alert" data-flx="soverix-guild-tags.guild-tag-profile-section.error">
					{error}
				</div>
			)}
		</SettingsSection>
	);
});
