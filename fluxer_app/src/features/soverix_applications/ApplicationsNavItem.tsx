// SPDX-License-Identifier: AGPL-3.0-or-later

import dmStyles from '@app/features/channel/components/direct_message/DirectMessageList.module.css';
import {openMyApplications} from '@app/features/soverix_applications/ApplicationCommands';
import {applicationText} from '@app/features/soverix_applications/ApplicationMessages';
import Applications from '@app/features/soverix_applications/Applications';
import FocusRing from '@app/features/ui/focus_ring/FocusRing';
import {useLingui} from '@lingui/react';
import {ClipboardTextIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';

/** The "My applications" row in the home sidebar. Only for whoever waits, was turned down or has not sent it yet. It opens a window, not a page. */
export const ApplicationsNavItem = observer(({variant}: {variant: 'desktop' | 'mobile'}) => {
	useLingui();
	const open = () => void openMyApplications();

	if (Applications.list.every(({status}) => status === 'joined') && Applications.offers.length === 0) {
		return null;
	}

	if (variant === 'mobile') {
		return (
			<FocusRing offset={-2} data-flx="soverix-applications.applications-nav-item.focus-ring">
				<button
					type="button"
					onClick={open}
					className={dmStyles.mobilePersonalNotesButton}
					data-flx="soverix-applications.applications-nav-item.mobile-button.open"
				>
					<div
						className={dmStyles.mobileSpecialButtonContent}
						data-flx="soverix-applications.applications-nav-item.mobile-content"
					>
						<div
							className={dmStyles.mobileSpecialButtonIcon}
							data-flx="soverix-applications.applications-nav-item.mobile-icon"
						>
							<ClipboardTextIcon
								weight="fill"
								className={dmStyles.iconSize5}
								data-flx="soverix-applications.applications-nav-item.icon"
							/>
						</div>
						<div
							className={dmStyles.mobileSpecialButtonText}
							data-flx="soverix-applications.applications-nav-item.mobile-text"
						>
							<span
								className={dmStyles.mobileSpecialButtonLabel}
								data-flx="soverix-applications.applications-nav-item.mobile-label"
							>
								{applicationText('mine')}
							</span>
						</div>
					</div>
				</button>
			</FocusRing>
		);
	}

	return (
		<FocusRing offset={-2} data-flx="soverix-applications.applications-nav-item.focus-ring--2">
			<button
				type="button"
				className={dmStyles.clickableItem}
				onClick={open}
				data-flx="soverix-applications.applications-nav-item.button.open"
			>
				<div className={dmStyles.clickableItemContent} data-flx="soverix-applications.applications-nav-item.content">
					<div className={dmStyles.clickableItemIcon} data-flx="soverix-applications.applications-nav-item.item-icon">
						<ClipboardTextIcon
							weight="fill"
							className={dmStyles.iconSize5}
							data-flx="soverix-applications.applications-nav-item.icon--2"
						/>
					</div>
					<span className={dmStyles.clickableItemText} data-flx="soverix-applications.applications-nav-item.text">
						{applicationText('mine')}
					</span>
				</div>
			</button>
		</FocusRing>
	);
});
