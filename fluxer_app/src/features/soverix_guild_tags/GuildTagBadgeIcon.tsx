// SPDX-License-Identifier: AGPL-3.0-or-later

import {isSoverixGuildTagBadge, type SoverixGuildTagBadge} from '@fluxer/constants/src/SoverixGuildTagConstants';
import {
	CrownIcon,
	DiamondIcon,
	DropIcon,
	FlameIcon,
	GameControllerIcon,
	GhostIcon,
	HeartIcon,
	type Icon,
	LeafIcon,
	LightningIcon,
	MoonIcon,
	MusicNoteIcon,
	PawPrintIcon,
	PlanetIcon,
	RocketIcon,
	ShieldIcon,
	SkullIcon,
	SnowflakeIcon,
	StarIcon,
	SunIcon,
	SwordIcon,
} from '@phosphor-icons/react';
import type React from 'react';

const ICONS: Readonly<Record<SoverixGuildTagBadge, Icon>> = {
	star: StarIcon,
	heart: HeartIcon,
	crown: CrownIcon,
	shield: ShieldIcon,
	sword: SwordIcon,
	flame: FlameIcon,
	lightning: LightningIcon,
	leaf: LeafIcon,
	moon: MoonIcon,
	sun: SunIcon,
	snowflake: SnowflakeIcon,
	drop: DropIcon,
	diamond: DiamondIcon,
	skull: SkullIcon,
	ghost: GhostIcon,
	rocket: RocketIcon,
	game: GameControllerIcon,
	music: MusicNoteIcon,
	paw: PawPrintIcon,
	planet: PlanetIcon,
};

export const guildTagColor = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/** The color applies to the badge only. The tag text keeps the theme color. */
export const GuildTagBadgeIcon: React.FC<{badge: string; color: number; size?: string}> = ({
	badge,
	color,
	size = '1em',
}) => {
	const BadgeIcon = isSoverixGuildTagBadge(badge) ? ICONS[badge] : StarIcon;
	return (
		<BadgeIcon
			size={size}
			weight="fill"
			color={guildTagColor(color)}
			aria-hidden="true"
			data-flx="soverix-guild-tags.guild-tag-badge-icon.badge-icon"
		/>
	);
};
