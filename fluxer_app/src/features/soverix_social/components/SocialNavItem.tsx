// SPDX-License-Identifier: AGPL-3.0-or-later

import {Routes} from '@app/app/Routes';
import dmStyles from '@app/features/channel/components/direct_message/DirectMessageList.module.css';
import * as RouterUtils from '@app/features/navigation/utils/RouterUtils';
import {useLocation} from '@app/features/platform/components/router/RouterReact';
import SessionManager from '@app/features/platform/state/AuthSession';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialAccess} from '@app/features/soverix_social/state/SocialAccess';
import FocusRing from '@app/features/ui/focus_ring/FocusRing';
import {useLingui} from '@lingui/react/macro';
import {NewspaperIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import {useEffect} from 'react';

/**
 * The "Social" row in the home sidebar, next to Personal notes and Premium.
 * Reuses the DM list's own classes so it looks exactly like its neighbours.
 * Hidden until the Social service confirms the account may use it (closed beta).
 */
export const SocialNavItem = observer(({variant}: {variant: 'desktop' | 'mobile'}) => {
	const {i18n} = useLingui();
	const location = useLocation();
	const isSelected = location.pathname === Routes.SOCIAL;
	const open = () => RouterUtils.transitionTo(Routes.SOCIAL);
	const userId = SessionManager.userId;

	useEffect(() => {
		if (userId !== null) SocialAccess.ensure();
	}, [userId]);

	if (SocialAccess.status !== 'enabled') {
		return null;
	}

	if (variant === 'mobile') {
		return (
			<FocusRing offset={-2} data-flx="soverix-social.social-nav-item.focus-ring">
				<button
					type="button"
					onClick={open}
					className={isSelected ? dmStyles.mobilePersonalNotesButtonSelected : dmStyles.mobilePersonalNotesButton}
					aria-current={isSelected ? 'page' : undefined}
					data-flx="soverix-social.social-nav-item.mobile-button.open"
				>
					<div className={dmStyles.mobileSpecialButtonContent} data-flx="soverix-social.social-nav-item.mobile-content">
						<div className={dmStyles.mobileSpecialButtonIcon} data-flx="soverix-social.social-nav-item.mobile-icon">
							<NewspaperIcon
								weight="fill"
								className={dmStyles.iconSize5}
								data-flx="soverix-social.social-nav-item.icon"
							/>
						</div>
						<div className={dmStyles.mobileSpecialButtonText} data-flx="soverix-social.social-nav-item.mobile-text">
							<span
								className={dmStyles.mobileSpecialButtonLabel}
								data-flx="soverix-social.social-nav-item.mobile-label"
							>
								{i18n._(S.navLabel)}
							</span>
						</div>
					</div>
				</button>
			</FocusRing>
		);
	}

	return (
		<FocusRing offset={-2} data-flx="soverix-social.social-nav-item.focus-ring--2">
			<button
				type="button"
				className={isSelected ? dmStyles.clickableItemSelected : dmStyles.clickableItem}
				onClick={open}
				aria-current={isSelected ? 'page' : undefined}
				data-flx="soverix-social.social-nav-item.button.open"
			>
				<div className={dmStyles.clickableItemContent} data-flx="soverix-social.social-nav-item.content">
					<div className={dmStyles.clickableItemIcon} data-flx="soverix-social.social-nav-item.item-icon">
						<NewspaperIcon
							weight="fill"
							className={dmStyles.iconSize5}
							data-flx="soverix-social.social-nav-item.icon--2"
						/>
					</div>
					<span className={dmStyles.clickableItemText} data-flx="soverix-social.social-nav-item.text">
						{i18n._(S.navLabel)}
					</span>
				</div>
			</button>
		</FocusRing>
	);
});
