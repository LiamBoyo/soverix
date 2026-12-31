// SPDX-License-Identifier: AGPL-3.0-or-later

import {Routes} from '@app/app/Routes';
import * as RouterUtils from '@app/features/navigation/utils/RouterUtils';
import MobileLayout from '@app/features/ui/state/MobileLayout';

/** The applications of a community, for whoever decides about them. Phones get a window. */
export function openReviewPage(guildId: string): void {
	if (!MobileLayout.enabled) {
		RouterUtils.transitionTo(Routes.guildApplications(guildId));
		return;
	}
	void import('@app/features/soverix_applications/ReviewModal').then(({openReviewModal}) => openReviewModal(guildId));
}
