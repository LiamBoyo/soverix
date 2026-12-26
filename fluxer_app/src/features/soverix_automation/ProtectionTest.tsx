// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_automation/Automation.module.css';
import {AutomationApi, automationErrorText} from '@app/features/soverix_automation/AutomationApi';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {type ProtectionDraft, toProtectionBody} from '@app/features/soverix_automation/ProtectionDraft';
import {Button} from '@app/features/ui/button/Button';
import {Textarea} from '@app/features/ui/components/form/FormInput';
import {SOVERIX_PROTECTION_TEST_MAX_LENGTH} from '@fluxer/constants/src/SoverixProtectionConstants';
import type {SoverixProtectionTestResponse} from '@fluxer/schema/src/domains/guild/SoverixProtectionSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useState} from 'react';

interface ProtectionTestProps {
	guildId: string;
	saved: ProtectionDraft;
	draft: ProtectionDraft;
}

/** Runs the real link rules of the API on a text, with the unsaved settings. */
export const ProtectionTest: React.FC<ProtectionTestProps> = observer(({guildId, saved, draft}) => {
	useLingui();
	const [text, setText] = useState('');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	/** Kept with the draft it is about: after another change it would be wrong. */
	const [checked, setChecked] = useState<{draft: ProtectionDraft; result: SoverixProtectionTestResponse} | null>(null);
	const result = checked?.draft === draft ? checked.result : null;
	const check = async () => {
		setBusy(true);
		setError(null);
		setChecked(null);
		try {
			const answer = await AutomationApi.testProtection(guildId, {text, settings: toProtectionBody(saved, draft)});
			setChecked({draft, result: answer});
		} catch (failure) {
			setError(automationErrorText(failure, 'wordsErrorTestBlocked'));
		} finally {
			setBusy(false);
		}
	};
	return (
		<div className={styles.test} data-flx="soverix-automation.protection-test.section">
			<h3 className={styles.cardTitle} data-flx="soverix-automation.protection-test.title">
				{automationText('testTitle')}
			</h3>
			<div className={styles.muted} data-flx="soverix-automation.protection-test.note">
				{`${automationText('protectionTestNote')} ${automationText('wordsTestExempt')}`}
			</div>
			<Textarea
				label={automationText('protectionTestText')}
				value={text}
				onChange={(event) => {
					setText(event.target.value);
					setChecked(null);
				}}
				maxLength={SOVERIX_PROTECTION_TEST_MAX_LENGTH}
				minRows={2}
				maxRows={8}
				data-flx="soverix-automation.protection-test.text"
			/>
			<Button
				variant="secondary"
				small
				fitContent
				onClick={() => void check()}
				disabled={text.trim() === ''}
				submitting={busy}
				data-flx="soverix-automation.protection-test.check"
			>
				{automationText('wordsTestButton')}
			</Button>
			{error && (
				<div className={styles.error} role="alert" data-flx="soverix-automation.protection-test.error">
					{error}
				</div>
			)}
			{result && (
				<div className={styles.preview} role="status" data-flx="soverix-automation.protection-test.result">
					<div
						className={result.action !== null && result.action !== 'log' ? styles.error : styles.content}
						data-flx="soverix-automation.protection-test.verdict"
					>
						{automationText(`wordsTestResult_${result.action ?? 'none'}`)}
					</div>
					{result.links.length === 0 && (
						<div className={styles.muted} data-flx="soverix-automation.protection-test.no-link">
							{automationText('protectionTestNoLink')}
						</div>
					)}
					{result.links.map(({kind, text: link, reason, stopped}) => (
						<div
							key={`${kind}:${link}`}
							className={stopped ? styles.error : styles.content}
							data-flx="soverix-automation.protection-test.link"
						>
							{`${link}: ${automationText(`protectionReason_${reason}`)}`}
						</div>
					))}
				</div>
			)}
		</div>
	);
});
