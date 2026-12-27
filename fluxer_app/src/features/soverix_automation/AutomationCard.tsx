// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_automation/Automation.module.css';
import {type AutomationTextKey, automationText} from '@app/features/soverix_automation/AutomationMessages';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import type {SoverixAutomationModule} from '@fluxer/constants/src/SoverixAutomationConstants';
import {useLingui} from '@lingui/react';
import {
	ClipboardTextIcon,
	DoorOpenIcon,
	HandWavingIcon,
	type Icon,
	ShieldCheckIcon,
	ShieldWarningIcon,
	UserPlusIcon,
} from '@phosphor-icons/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';

/** The message modules, and the ones with their own settings. */
export type AutomationCardId = SoverixAutomationModule | 'roles' | 'words' | 'protection' | 'cases';

/** A new card gets an icon here, and its Title, Card and Description texts. */
const ICONS: Readonly<Record<AutomationCardId, Icon>> = {
	welcome: HandWavingIcon,
	goodbye: DoorOpenIcon,
	roles: UserPlusIcon,
	words: ShieldWarningIcon,
	protection: ShieldCheckIcon,
	cases: ClipboardTextIcon,
};

/** Puts the focus on the element when it appears: where the keyboard user was, or continues. */
export const focusOnMount = (element: HTMLElement | null) => element?.focus();

interface AutomationCardProps {
	module: AutomationCardId;
	enabled: boolean;
	channelName: string | null;
	unsaved: boolean;
	attention: boolean;
	focused: boolean;
	onOpen: () => void;
}

export const AutomationCard: React.FC<AutomationCardProps> = observer(
	({module, enabled, channelName, unsaved, attention, focused, onOpen}) => {
		useLingui();
		const ModuleIcon = ICONS[module];
		const notes: Array<AutomationTextKey> = [];
		if (attention) notes.push('stateAttention');
		if (unsaved) notes.push('stateUnsaved');
		return (
			<button
				type="button"
				ref={focused ? focusOnMount : undefined}
				className={styles.card}
				onClick={onOpen}
				data-flx="soverix-automation.automation-card.open"
			>
				<span className={styles.cardHeader} data-flx="soverix-automation.automation-card.header">
					<ModuleIcon size={remFromPx(24)} aria-hidden data-flx="soverix-automation.automation-card.icon" />
					<span
						className={clsx(styles.state, enabled && styles.stateOn)}
						data-flx="soverix-automation.automation-card.state"
					>
						{automationText(enabled ? 'stateOn' : 'stateOff')}
					</span>
				</span>
				<span className={styles.cardTitle} data-flx="soverix-automation.automation-card.title">
					{automationText(`${module}Title`)}
				</span>
				<span className={styles.muted} data-flx="soverix-automation.automation-card.description">
					{automationText(`${module}Card`)}
				</span>
				{channelName && (
					<span className={styles.cardChannel} data-flx="soverix-automation.automation-card.channel">
						{`#${channelName}`}
					</span>
				)}
				{notes.map((note) => (
					<span key={note} className={styles.cardNote} data-flx="soverix-automation.automation-card.note">
						{automationText(note)}
					</span>
				))}
			</button>
		);
	},
);
