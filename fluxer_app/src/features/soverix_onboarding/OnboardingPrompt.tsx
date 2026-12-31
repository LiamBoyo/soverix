// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import Navigation from '@app/features/navigation/state/Navigation';
import {failureCode, failureContext} from '@app/features/platform/utils/ResponseInspection';
import {openOnboarding} from '@app/features/soverix_onboarding/OnboardingCommands';
import {onboardingText} from '@app/features/soverix_onboarding/OnboardingMessages';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {SoverixOnboardingErrorCodes} from '@fluxer/constants/src/SoverixOnboardingConstants';

const MODAL_KEY = 'soverix-onboarding-prompt';

/**
 * For upstream code: when the API refused something because the member has to accept the rules first, says so with a
 * button that opens them (true). `guildId`: the community, by default the one that is open.
 */
export function promptForRules(error: unknown, guildId: string | null | undefined = Navigation.guildId): boolean {
	if (!guildId || failureCode(error) !== SoverixOnboardingErrorCodes.RULES_REQUIRED) return false;
	// About a person, not about the community that is open.
	if (failureContext(error)?.place === 'direct_message') return false;
	ModalCommands.pushWithKey(
		modal(() => (
			<ConfirmModal
				title={onboardingText('step_rules')}
				description={onboardingText('blockedMessage')}
				primaryText={onboardingText('barrierAction')}
				secondaryText={onboardingText('later')}
				// After this dialog has closed itself.
				onPrimary={() => void setTimeout(() => void openOnboarding(guildId), 0)}
				data-flx="soverix-onboarding.prompt-for-rules.confirm-modal"
			/>
		)),
		MODAL_KEY,
	);
	return true;
}
