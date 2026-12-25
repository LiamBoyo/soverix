// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_automation/Automation.module.css';
import {AutomationApi, automationErrorText} from '@app/features/soverix_automation/AutomationApi';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {toWordFilterBody, type WordFilterDraft} from '@app/features/soverix_automation/WordFilterDraft';
import {durationText} from '@app/features/soverix_automation/WordFilterDuration';
import {Button} from '@app/features/ui/button/Button';
import {Textarea} from '@app/features/ui/components/form/FormInput';
import {SOVERIX_WORD_FILTER_TEST_MAX_LENGTH} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {SoverixWordFilterTestResponse} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useState} from 'react';

interface WordFilterTestProps {
	guildId: string;
	saved: WordFilterDraft;
	draft: WordFilterDraft;
}

/** Runs the real filter of the API on a text, with the unsaved settings. */
export const WordFilterTest: React.FC<WordFilterTestProps> = observer(({guildId, saved, draft}) => {
	useLingui();
	const [text, setText] = useState('');
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	/** Kept with the draft it is about: after another change it would be wrong. */
	const [checked, setChecked] = useState<{draft: WordFilterDraft; result: SoverixWordFilterTestResponse} | null>(null);
	const result = checked?.draft === draft ? checked.result : null;
	const check = async () => {
		setBusy(true);
		setError(null);
		setChecked(null);
		try {
			const answer = await AutomationApi.testWordFilter(guildId, {text, settings: toWordFilterBody(saved, draft)});
			setChecked({draft, result: answer});
		} catch (failure) {
			setError(automationErrorText(failure, 'wordsErrorTestBlocked'));
		} finally {
			setBusy(false);
		}
	};
	return (
		<div className={styles.test} data-flx="soverix-automation.word-filter-test.section">
			<h3 className={styles.cardTitle} data-flx="soverix-automation.word-filter-test.title">
				{automationText('testTitle')}
			</h3>
			<div className={styles.muted} data-flx="soverix-automation.word-filter-test.note">
				{`${automationText('wordsTestNote')} ${automationText('wordsTestExempt')}`}
			</div>
			<Textarea
				label={automationText('wordsTestText')}
				value={text}
				onChange={(event) => {
					setText(event.target.value);
					setChecked(null);
				}}
				maxLength={SOVERIX_WORD_FILTER_TEST_MAX_LENGTH}
				minRows={2}
				maxRows={8}
				data-flx="soverix-automation.word-filter-test.text"
			/>
			<Button
				variant="secondary"
				small
				fitContent
				onClick={() => void check()}
				disabled={text.trim() === ''}
				submitting={busy}
				data-flx="soverix-automation.word-filter-test.check"
			>
				{automationText('wordsTestButton')}
			</Button>
			{error && (
				<div className={styles.error} role="alert" data-flx="soverix-automation.word-filter-test.error">
					{error}
				</div>
			)}
			{result && (
				<div className={styles.preview} role="status" data-flx="soverix-automation.word-filter-test.result">
					<div
						className={result.action !== null && result.action !== 'log' ? styles.error : styles.content}
						data-flx="soverix-automation.word-filter-test.verdict"
					>
						{[
							automationText(`wordsTestResult_${result.action ?? 'none'}`),
							...(result.allowed ? [automationText('wordsTestAllowed')] : []),
						].join(' ')}
					</div>
					{result.matches.map((match) => (
						<div
							key={`${match.text}:${match.form}`}
							className={styles.content}
							data-flx="soverix-automation.word-filter-test.match"
						>
							{`${automationText('wordsTestRule')} ${match.text} (${automationText(`wordsMode_${match.mode}`)}, ${automationText(`wordsAction_${match.action}`)}${match.timeout_minutes ? `, ${durationText(match.timeout_minutes)}` : ''}). ${automationText('wordsTestForm')} ${automationText(`wordsForm_${match.form}`)}.`}
						</div>
					))}
					{result.forms.length > 0 && (
						<div className={styles.cardTitle} data-flx="soverix-automation.word-filter-test.forms-title">
							{automationText('wordsTestForms')}
						</div>
					)}
					{result.forms.map(({form, text: value}) => (
						<div key={form} className={styles.muted} data-flx="soverix-automation.word-filter-test.form">
							{`${automationText(`wordsForm_${form}`)}: `}
							<span
								className={result.matches.some((match) => match.form === form) ? styles.error : styles.content}
								data-flx="soverix-automation.word-filter-test.form-text"
							>
								{value}
							</span>
						</div>
					))}
				</div>
			)}
		</div>
	);
});
