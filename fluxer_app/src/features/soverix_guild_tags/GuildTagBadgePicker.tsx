// SPDX-License-Identifier: AGPL-3.0-or-later

import {Logger} from '@app/features/platform/utils/AppLogger';
import {GuildTagApi} from '@app/features/soverix_guild_tags/GuildTagApi';
import {GuildTagBadgeIcon} from '@app/features/soverix_guild_tags/GuildTagBadgeIcon';
import {guildTagText} from '@app/features/soverix_guild_tags/GuildTagMessages';
import styles from '@app/features/soverix_guild_tags/GuildTags.module.css';
import {SegmentedTabs} from '@app/features/ui/segmented_tabs/SegmentedTabs';
import {Tooltip} from '@app/features/ui/tooltip/Tooltip';
import {
	isSoverixPixelBadge,
	SOVERIX_GUILD_TAG_BADGES,
	type SoverixGuildTagBadge,
} from '@fluxer/constants/src/SoverixGuildTagConstants';
import type {SoverixGuildTagIconCategory} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useState} from 'react';

const logger = new Logger('GuildTagBadgePicker');

interface BadgeChoice {
	badge: SoverixGuildTagBadge;
	name: string;
	selected: boolean;
}

interface BadgeGridProps {
	label: string;
	choices: ReadonlyArray<BadgeChoice>;
	color: number;
	disabled: boolean;
	onChange: (badge: SoverixGuildTagBadge) => void;
}

const BadgeGrid: React.FC<BadgeGridProps> = ({label, choices, color, disabled, onChange}) => (
	<div
		className={styles.options}
		role="radiogroup"
		aria-label={label}
		data-flx="soverix-guild-tags.guild-tag-badge-picker.grid"
	>
		{choices.map(({badge, name, selected}) => (
			<Tooltip key={badge} text={name} data-flx="soverix-guild-tags.guild-tag-badge-picker.tooltip">
				{/* The wrapper gets the hover, because a disabled button has no mouse events. */}
				<span className={styles.choice} data-flx="soverix-guild-tags.guild-tag-badge-picker.choice-wrapper">
					<button
						type="button"
						role="radio"
						aria-checked={selected}
						aria-label={name}
						className={styles.option}
						disabled={disabled}
						onClick={() => onChange(badge)}
						data-flx="soverix-guild-tags.guild-tag-badge-picker.choice"
					>
						<GuildTagBadgeIcon
							badge={badge}
							color={color}
							size={isSoverixPixelBadge(badge) ? '2rem' : '1.25rem'}
							data-flx="soverix-guild-tags.guild-tag-badge-picker.choice-icon"
						/>
					</button>
				</span>
			</Tooltip>
		))}
	</div>
);

interface GuildTagBadgePickerProps {
	badge: SoverixGuildTagBadge;
	color: number;
	disabled: boolean;
	onChange: (badge: SoverixGuildTagBadge) => void;
}

/** The built-in badges, and the pixel icons that staff uploaded. Without any upload only the built-in ones show. */
export const GuildTagBadgePicker: React.FC<GuildTagBadgePickerProps> = observer(
	({badge, color, disabled, onChange}) => {
		useLingui();
		const [categories, setCategories] = useState<ReadonlyArray<SoverixGuildTagIconCategory>>([]);
		const [style, setStyle] = useState<'classic' | 'pixel'>(isSoverixPixelBadge(badge) ? 'pixel' : 'classic');
		useEffect(() => {
			let active = true;
			GuildTagApi.icons().then(
				(loaded) => active && setCategories(loaded.filter((category) => category.icons.length > 0)),
				(error) => logger.warn('Could not load the pixel icons', error),
			);
			return () => {
				active = false;
			};
		}, []);
		const grid = {color, disabled, onChange};
		const selectedIcon = categories
			.flatMap((category) => category.icons)
			.find((icon) => icon.variants.some((variant) => variant.badge === badge));
		return (
			<div className={styles.picker} data-flx="soverix-guild-tags.guild-tag-badge-picker.picker">
				{categories.length > 0 && (
					<SegmentedTabs
						tabs={[
							{id: 'classic', label: guildTagText('styleClassic')},
							{id: 'pixel', label: guildTagText('stylePixel')},
						]}
						selectedTab={style}
						onTabChange={setStyle}
						ariaLabel={guildTagText('badgeStyle')}
						semantics="radio"
						data-flx="soverix-guild-tags.guild-tag-badge-picker.style"
					/>
				)}
				{categories.length === 0 || style === 'classic' ? (
					<BadgeGrid
						{...grid}
						label={guildTagText('badgeField')}
						choices={SOVERIX_GUILD_TAG_BADGES.map((builtIn) => ({
							badge: builtIn,
							name: guildTagText(`badge_${builtIn}`),
							selected: builtIn === badge,
						}))}
						data-flx="soverix-guild-tags.guild-tag-badge-picker.classic"
					/>
				) : (
					<>
						<div className={styles.pickerScroll} data-flx="soverix-guild-tags.guild-tag-badge-picker.library">
							{categories.map((category) => (
								<div
									key={category.id}
									className={styles.picker}
									data-flx="soverix-guild-tags.guild-tag-badge-picker.category"
								>
									<div
										className={styles.pickerTitle}
										data-flx="soverix-guild-tags.guild-tag-badge-picker.category-name"
									>
										{category.name}
									</div>
									<BadgeGrid
										{...grid}
										label={category.name}
										choices={category.icons.map((icon) => ({
											// The chosen icon shows in the chosen color.
											badge: icon === selectedIcon ? badge : icon.variants[0]!.badge,
											name: icon.name,
											selected: icon === selectedIcon,
										}))}
										data-flx="soverix-guild-tags.guild-tag-badge-picker.category-grid"
									/>
								</div>
							))}
						</div>
						{selectedIcon && selectedIcon.variants.length > 1 && (
							<div className={styles.picker} data-flx="soverix-guild-tags.guild-tag-badge-picker.variants">
								<div className={styles.pickerTitle} data-flx="soverix-guild-tags.guild-tag-badge-picker.variants-title">
									{guildTagText('colorVariant')}: {selectedIcon.name}
								</div>
								<BadgeGrid
									{...grid}
									label={guildTagText('colorVariant')}
									choices={selectedIcon.variants.map((variant) => ({
										badge: variant.badge,
										name: variant.name,
										selected: variant.badge === badge,
									}))}
									data-flx="soverix-guild-tags.guild-tag-badge-picker.variants-grid"
								/>
							</div>
						)}
					</>
				)}
			</div>
		);
	},
);
