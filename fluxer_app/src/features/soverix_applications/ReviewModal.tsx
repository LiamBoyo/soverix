// SPDX-License-Identifier: AGPL-3.0-or-later

import * as Modal from '@app/features/app/components/dialogs/Modal';
import {applicationText} from '@app/features/soverix_applications/ApplicationMessages';
import {ReviewList} from '@app/features/soverix_applications/ReviewList';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

/** Mobile has no room for a page next to the channel list, so it opens over it. */
const ReviewModal: React.FC<{guildId: string}> = observer(({guildId}) => {
	useLingui();
	return (
		<Modal.Root size="medium" data-flx="soverix-applications.review-modal.root">
			<Modal.Header title={applicationText('navLabel')} data-flx="soverix-applications.review-modal.header" />
			<Modal.Content data-flx="soverix-applications.review-modal.content">
				<Modal.ContentLayout data-flx="soverix-applications.review-modal.layout">
					<ReviewList guildId={guildId} data-flx="soverix-applications.review-modal.list" />
				</Modal.ContentLayout>
			</Modal.Content>
		</Modal.Root>
	);
});

export function openReviewModal(guildId: string): void {
	ModalCommands.pushWithKey(
		modal(() => <ReviewModal guildId={guildId} data-flx="soverix-applications.open-review-modal.modal" />),
		'soverix-application-review',
	);
}
