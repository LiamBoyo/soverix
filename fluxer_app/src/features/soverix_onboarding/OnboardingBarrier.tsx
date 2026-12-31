// SPDX-License-Identifier: AGPL-3.0-or-later

import {BarrierBase} from '@app/features/channel/components/barriers/BarrierComponents';
import {openOnboarding} from '@app/features/soverix_onboarding/OnboardingCommands';
import {onboardingText} from '@app/features/soverix_onboarding/OnboardingMessages';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Button} from '@app/features/ui/button/Button';
import {useLingui} from '@lingui/react';
import {SignpostIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

/** Stands where the message field would be, until the member accepts the rules. */
export const OnboardingBarrier: React.FC<{guildId: string}> = observer(({guildId}) => {
	useLingui();
	return (
		<BarrierBase
			message={onboardingText('barrier')}
			icon={<SignpostIcon size={remFromPx(18)} weight="fill" data-flx="soverix-onboarding.onboarding-barrier.icon" />}
			action={
				<Button
					small
					onClick={() => void openOnboarding(guildId)}
					data-flx="soverix-onboarding.onboarding-barrier.open"
				>
					{onboardingText('barrierAction')}
				</Button>
			}
			data-flx="soverix-onboarding.onboarding-barrier.barrier"
		/>
	);
});
