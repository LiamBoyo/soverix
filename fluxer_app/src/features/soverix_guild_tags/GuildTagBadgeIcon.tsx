// SPDX-License-Identifier: AGPL-3.0-or-later

import {mediaUrl} from '@app/features/messaging/utils/MessagingUrlUtils';
import styles from '@app/features/soverix_guild_tags/GuildTags.module.css';
import {
	isSoverixBuiltInBadge,
	type SoverixBuiltInBadge,
	soverixPixelBadgePath,
} from '@fluxer/constants/src/SoverixGuildTagConstants';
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
import {clsx} from 'clsx';
import type React from 'react';
import {useState} from 'react';

const ICONS: Readonly<Record<SoverixBuiltInBadge, Icon>> = {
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

/** Keeps hard pixel edges when the image is enlarged. Shrinking with them would drop whole rows of pixels. */
const PixelIcon: React.FC<{src: string; size: string; onError: () => void}> = ({src, size, onError}) => {
	const [enlarged, setEnlarged] = useState(false);
	return (
		<img
			src={src}
			alt=""
			draggable={false}
			className={clsx(styles.pixelIcon, enlarged && styles.pixelIconSharp)}
			style={{width: size, height: size}}
			onLoad={({currentTarget: image}) =>
				setEnlarged(image.clientWidth * window.devicePixelRatio >= Math.max(image.naturalWidth, image.naturalHeight))
			}
			onError={onError}
			data-flx="soverix-guild-tags.guild-tag-badge-icon.pixel-icon"
		/>
	);
};

/**
 * The color applies to the built-in badges only: a pixel icon has its own colors, and the tag text keeps the theme
 * color. A pixel icon that cannot load, such as one that staff just deleted, shows as the star.
 */
export const GuildTagBadgeIcon: React.FC<{badge: string; color: number; size?: string}> = ({
	badge,
	color,
	size = '1em',
}) => {
	const [failedPath, setFailedPath] = useState<string | null>(null);
	const pixelPath = soverixPixelBadgePath(badge);
	if (pixelPath && pixelPath !== failedPath) {
		return (
			<PixelIcon
				key={pixelPath}
				src={mediaUrl(pixelPath)}
				size={size}
				onError={() => setFailedPath(pixelPath)}
				data-flx="soverix-guild-tags.guild-tag-badge-icon.pixel"
			/>
		);
	}
	const BadgeIcon = isSoverixBuiltInBadge(badge) ? ICONS[badge] : StarIcon;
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
