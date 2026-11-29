// SPDX-License-Identifier: AGPL-3.0-or-later

import {resolveSocialUrl, type SocialMedia} from '@app/features/soverix_social/api/SocialApi';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import clsx from 'clsx';

export const SocialMediaGrid = ({media}: {media: ReadonlyArray<SocialMedia>}) => {
	if (media.length === 0) return null;
	return (
		<div
			className={clsx(styles.mediaGrid, media.length === 1 && styles.mediaGridSingle)}
			data-flx="soverix-social.social-media-grid.media-grid"
		>
			{media.map((item) => {
				const url = resolveSocialUrl(item.url);
				return (
					<a
						key={item.id}
						href={url}
						target="_blank"
						rel="noreferrer noopener"
						className={styles.mediaItem}
						data-flx="soverix-social.social-media-grid.media-item"
					>
						<img
							src={url}
							alt=""
							loading="lazy"
							width={item.width}
							height={item.height}
							data-flx="soverix-social.social-media-grid.img"
						/>
					</a>
				);
			})}
		</div>
	);
};
