// SPDX-License-Identifier: AGPL-3.0-or-later

import {isIOSMobileOrTabletUserAgent} from '@app/features/platform/notifications/NotificationAlertOptions';
import AppStorage from '@app/features/platform/state/PersistentStorage';
import {isDesktop} from '@app/features/ui/utils/NativeUtils';
import {isMobileOrTablet, isStandalonePwa} from '@app/features/ui/utils/PwaUtils';
import {makeAutoObservable} from 'mobx';

const DISMISSED_KEY = 'soverix:home-screen-hint-dismissed';

/**
 * Phones get push only when Soverix was started from the home screen. In a tab the upstream banner would ask for a
 * permission that leads nowhere, and Safari on an iPhone has no such permission at all.
 *
 * Closing the hint is remembered on this device only: the upstream flag is synced, and would also hide the banner that
 * turns push on after the installation.
 */
class HomeScreenHint {
	dismissed = AppStorage.getItem(DISMISSED_KEY) === '1';

	constructor() {
		makeAutoObservable(this, {}, {autoBind: true});
	}

	/** Whether this is a browser tab on a phone or a tablet. */
	get applies(): boolean {
		return !isDesktop() && isMobileOrTablet() && !isStandalonePwa();
	}

	get isIos(): boolean {
		return isIOSMobileOrTabletUserAgent(navigator.userAgent, navigator.maxTouchPoints);
	}

	dismiss(): void {
		this.dismissed = true;
		AppStorage.setItem(DISMISSED_KEY, '1');
	}
}

export default new HomeScreenHint();
