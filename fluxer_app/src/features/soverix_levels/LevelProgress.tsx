// SPDX-License-Identifier: AGPL-3.0-or-later

import {levelLabel, progressLabel} from '@app/features/soverix_levels/LevelMessages';
import styles from '@app/features/soverix_levels/Levels.module.css';
import type {SoverixLevelProgressResponse} from '@fluxer/schema/src/domains/user/SoverixLevelSchemas';
import clsx from 'clsx';

/** XP inside the current level, the XP the level needs, and the filled share of the bar (0..1). */
export function progressParts(progress: SoverixLevelProgressResponse): {
	current: number;
	needed: number;
	ratio: number;
} {
	const needed = Math.max(1, progress.next_level_xp - progress.level_start_xp);
	const current = Math.min(needed, Math.max(0, progress.total_xp - progress.level_start_xp));
	return {current, needed, ratio: current / needed};
}

export function LevelBar({ratio, className}: {ratio: number; className?: string}) {
	return (
		<div className={clsx(styles.bar, className)} data-flx="soverix-levels.level-bar.bar">
			<div
				className={styles.barFill}
				style={{width: `${Math.round(Math.min(1, Math.max(0, ratio)) * 1000) / 10}%`}}
				data-flx="soverix-levels.level-bar.bar-fill"
			/>
		</div>
	);
}

/** "Level 7", a bar and "40 / 155 XP". */
export function LevelProgress({
	progress,
	compact = false,
}: {
	progress: SoverixLevelProgressResponse;
	compact?: boolean;
}) {
	const {current, needed, ratio} = progressParts(progress);
	const progressText = progressLabel(current, needed);
	return (
		<div
			className={clsx(styles.progress, compact && styles.progressCompact)}
			role="group"
			aria-label={`${levelLabel(progress.level)}, ${progressText}`}
			data-flx="soverix-levels.level-progress.progress"
		>
			<div className={styles.progressHeader} data-flx="soverix-levels.level-progress.progress-header">
				<span className={styles.levelName} data-flx="soverix-levels.level-progress.level-name">
					{levelLabel(progress.level)}
				</span>
				<span className={styles.progressText} data-flx="soverix-levels.level-progress.progress-text">
					{progressText}
				</span>
			</div>
			<LevelBar ratio={ratio} data-flx="soverix-levels.level-progress.level-bar" />
		</div>
	);
}
