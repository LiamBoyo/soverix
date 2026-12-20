// SPDX-License-Identifier: AGPL-3.0-or-later

import {Routes} from '@app/app/Routes';
import dmStyles from '@app/features/channel/components/direct_message/DirectMessageList.module.css';
import * as RouterUtils from '@app/features/navigation/utils/RouterUtils';
import {useLocation} from '@app/features/platform/components/router/RouterReact';
import SessionManager from '@app/features/platform/state/AuthSession';
import LevelAccess from '@app/features/soverix_levels/LevelAccess';
import {levelText} from '@app/features/soverix_levels/LevelMessages';
import FocusRing from '@app/features/ui/focus_ring/FocusRing';
import {useLingui} from '@lingui/react';
import {TrophyIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import {useEffect} from 'react';

/**
 * The "Leaderboard" row in the home sidebar, under Social. Reuses the DM list's own classes so it looks exactly like
 * its neighbours. Hidden while LevelUP is not live.
 */
export const LevelsNavItem = observer(({variant}: {variant: 'desktop' | 'mobile'}) => {
	useLingui();
	const location = useLocation();
	const isSelected = location.pathname === Routes.LEVELS;
	const open = () => RouterUtils.transitionTo(Routes.LEVELS);
	const userId = SessionManager.userId;

	useEffect(() => {
		if (userId !== null) LevelAccess.ensure();
	}, [userId]);

	if (!LevelAccess.enabled) {
		return null;
	}

	if (variant === 'mobile') {
		return (
			<FocusRing offset={-2} data-flx="soverix-levels.levels-nav-item.focus-ring">
				<button
					type="button"
					onClick={open}
					className={isSelected ? dmStyles.mobilePersonalNotesButtonSelected : dmStyles.mobilePersonalNotesButton}
					aria-current={isSelected ? 'page' : undefined}
					data-flx="soverix-levels.levels-nav-item.mobile-button.open"
				>
					<div className={dmStyles.mobileSpecialButtonContent} data-flx="soverix-levels.levels-nav-item.mobile-content">
						<div className={dmStyles.mobileSpecialButtonIcon} data-flx="soverix-levels.levels-nav-item.mobile-icon">
							<TrophyIcon weight="fill" className={dmStyles.iconSize5} data-flx="soverix-levels.levels-nav-item.icon" />
						</div>
						<div className={dmStyles.mobileSpecialButtonText} data-flx="soverix-levels.levels-nav-item.mobile-text">
							<span
								className={dmStyles.mobileSpecialButtonLabel}
								data-flx="soverix-levels.levels-nav-item.mobile-label"
							>
								{levelText('navLabel')}
							</span>
						</div>
					</div>
				</button>
			</FocusRing>
		);
	}

	return (
		<FocusRing offset={-2} data-flx="soverix-levels.levels-nav-item.focus-ring--2">
			<button
				type="button"
				className={isSelected ? dmStyles.clickableItemSelected : dmStyles.clickableItem}
				onClick={open}
				aria-current={isSelected ? 'page' : undefined}
				data-flx="soverix-levels.levels-nav-item.button.open"
			>
				<div className={dmStyles.clickableItemContent} data-flx="soverix-levels.levels-nav-item.content">
					<div className={dmStyles.clickableItemIcon} data-flx="soverix-levels.levels-nav-item.item-icon">
						<TrophyIcon
							weight="fill"
							className={dmStyles.iconSize5}
							data-flx="soverix-levels.levels-nav-item.icon--2"
						/>
					</div>
					<span className={dmStyles.clickableItemText} data-flx="soverix-levels.levels-nav-item.text">
						{levelText('navLabel')}
					</span>
				</div>
			</button>
		</FocusRing>
	);
});
