// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_automation/Automation.module.css';
import {AutomationApi, automationErrorText} from '@app/features/soverix_automation/AutomationApi';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import type {SoverixAutomationModule} from '@fluxer/constants/src/SoverixAutomationConstants';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useState} from 'react';

interface AutomationTestProps {
	guildId: string;
	module: SoverixAutomationModule;
	channelId: string | null;
	/** The text as the API stores it, with <#id> links. */
	text: string;
	disabled: boolean;
	/** Test messages that can still be taken back. The tab keeps them, so they survive going back to the cards. */
	sent: ReadonlyArray<string>;
	onSentChange: (update: (sent: ReadonlyArray<string>) => ReadonlyArray<string>) => void;
}

/** Sends the unsaved text for real, as if the current user had just joined or left. */
export const AutomationTest: React.FC<AutomationTestProps> = observer(
	({guildId, module, channelId, text, disabled, sent, onSentChange}) => {
		useLingui();
		const [busy, setBusy] = useState<'send' | 'delete' | null>(null);
		const [error, setError] = useState<string | null>(null);
		const run = async (kind: 'send' | 'delete', action: () => Promise<void>) => {
			setBusy(kind);
			setError(null);
			try {
				await action();
				ToastCommands.createToast({
					type: 'success',
					children: automationText(kind === 'send' ? 'testSent' : 'testDeleted'),
				});
			} catch (failure) {
				setError(automationErrorText(failure));
			} finally {
				setBusy(null);
			}
		};
		const send = () => {
			if (!channelId || !text.trim()) {
				setError(automationText('errorIncomplete'));
				return;
			}
			void run('send', async () => {
				const id = await AutomationApi.sendTest(guildId, {module, channel_id: channelId, text});
				onSentChange((current) => [...current, id]);
			});
		};
		const removeLast = () =>
			void run('delete', async () => {
				const id = sent.at(-1)!;
				await AutomationApi.deleteTest(guildId, id);
				onSentChange((current) => current.filter((other) => other !== id));
			});
		return (
			<div className={styles.test} data-flx="soverix-automation.automation-test.section">
				<div className={styles.cardTitle} data-flx="soverix-automation.automation-test.title">
					{automationText('testTitle')}
				</div>
				<div className={styles.muted} data-flx="soverix-automation.automation-test.note">
					{automationText(`${module}TestNote`)}
				</div>
				<div className={styles.row} data-flx="soverix-automation.automation-test.actions">
					<Button
						variant="secondary"
						small
						fitContent
						onClick={send}
						disabled={disabled || busy === 'delete'}
						submitting={busy === 'send'}
						data-flx="soverix-automation.automation-test.send"
					>
						{automationText('testSend')}
					</Button>
					{sent.length > 0 && (
						<Button
							variant="danger"
							small
							fitContent
							onClick={removeLast}
							disabled={busy === 'send'}
							submitting={busy === 'delete'}
							data-flx="soverix-automation.automation-test.delete"
						>
							{sent.length > 1 ? `${automationText('testDelete')} (${sent.length})` : automationText('testDelete')}
						</Button>
					)}
				</div>
				{error && (
					<div className={styles.error} role="alert" data-flx="soverix-automation.automation-test.error">
						{error}
					</div>
				)}
			</div>
		);
	},
);
