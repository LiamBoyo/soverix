// SPDX-License-Identifier: AGPL-3.0-or-later

import LevelAccess from '@app/features/soverix_levels/LevelAccess';
import {LevelProgress} from '@app/features/soverix_levels/LevelProgress';
import styles from '@app/features/soverix_levels/Levels.module.css';
import {ProfileLevels} from '@app/features/soverix_levels/ProfileLevels';
import Users from '@app/features/user/state/Users';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import {useEffect} from 'react';

/**
 * The level with a progress bar on profiles (popout, full profile, mobile sheet). Shows nothing while LevelUP is not
 * live, for bots and system users, and when the user keeps the level off their profile.
 */
export const ProfileLevel = observer(({userId, compact = false}: {userId: string; compact?: boolean}) => {
	useLingui();
	const enabled = LevelAccess.enabled;
	const user = Users.getUser(userId);
	const eligible = enabled && !(user?.bot || user?.system);
	useEffect(() => {
		LevelAccess.ensure();
		if (eligible) ProfileLevels.ensure(userId);
	}, [eligible, userId]);
	if (!eligible) return null;
	const entry = ProfileLevels.get(userId);
	if (entry?.state !== 'shown') return null;
	return (
		<div className={styles.profileLevel} data-flx="soverix-levels.profile-level.profile-level">
			<LevelProgress
				progress={entry.progress}
				compact={compact}
				data-flx="soverix-levels.profile-level.level-progress"
			/>
		</div>
	);
});
