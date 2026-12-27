// SPDX-License-Identifier: AGPL-3.0-or-later

import {renderChannelOption} from '@app/features/channel/components/ChannelOptionLabel';
import Permission from '@app/features/permissions/state/Permission';
import styles from '@app/features/soverix_automation/Automation.module.css';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import type {LinkableChannel} from '@app/features/soverix_automation/AutomationText';
import {useCaseAccess} from '@app/features/soverix_automation/CaseAccess';
import type {WordFilterState} from '@app/features/soverix_automation/UseWordFilter';
import type {WordFilterDraft} from '@app/features/soverix_automation/WordFilterDraft';
import {WordFilterExemptions} from '@app/features/soverix_automation/WordFilterExemptions';
import {actionOptions, WordFilterAllowed, WordFilterList} from '@app/features/soverix_automation/WordFilterList';
import {WordFilterSanctions} from '@app/features/soverix_automation/WordFilterSanctions';
import {WordFilterTest} from '@app/features/soverix_automation/WordFilterTest';
import {WordFilterTimeouts} from '@app/features/soverix_automation/WordFilterTimeouts';
import {WordFilterWarnings} from '@app/features/soverix_automation/WordFilterWarnings';
import {Button} from '@app/features/ui/button/Button';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {Spinner} from '@app/features/ui/components/Spinner';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {
	SOVERIX_WORD_FILTER_CHECKS,
	type SoverixWordFilterAction,
} from '@fluxer/constants/src/SoverixWordFilterConstants';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

interface WordFilterEditorProps {
	guildId: string;
	state: WordFilterState;
	/** Channels that can hold the log. */
	targets: ReadonlyArray<LinkableChannel>;
	disabled: boolean;
}

export const WordFilterEditor: React.FC<WordFilterEditorProps> = observer(({guildId, state, targets, disabled}) => {
	useLingui();
	const access = useCaseAccess(guildId);
	const {saved, draft, loadError, change} = state;
	if (!saved || !draft) {
		return loadError ? (
			<div className={styles.error} role="alert" data-flx="soverix-automation.word-filter-editor.load-error">
				{loadError}
			</div>
		) : (
			<Spinner data-flx="soverix-automation.word-filter-editor.spinner" />
		);
	}
	const canTimeOut = Permission.can(Permissions.MODERATE_MEMBERS, {guildId});
	const ownActions = draft.entries.filter(({action}) => action !== null).length;
	const patch = (values: Partial<WordFilterDraft>) => change((current) => ({...current, ...values}));
	return (
		<section className={styles.section} data-flx="soverix-automation.word-filter-editor.section">
			<div data-flx="soverix-automation.word-filter-editor.header">
				<h2 className={styles.title} data-flx="soverix-automation.word-filter-editor.title">
					{automationText('wordsTitle')}
				</h2>
				<div className={styles.muted} data-flx="soverix-automation.word-filter-editor.description">
					{automationText('wordsDescription')}
				</div>
			</div>
			<Switch
				label={automationText('wordsEnable')}
				value={draft.enabled}
				onChange={(enabled) => patch({enabled})}
				disabled={disabled}
				data-flx="soverix-automation.word-filter-editor.enable"
			/>
			{/* The warnings are about the saved settings. */}
			{draft.log_channel_id === saved.log_channel_id &&
				saved.warnings.map((warning) => (
					<div
						key={warning}
						className={styles.notice}
						role="status"
						data-flx="soverix-automation.word-filter-editor.warning"
					>
						{automationText(
							warning === 'log_public' && draft.log_full_words ? 'wordsWarn_log_public_masked' : `wordsWarn_${warning}`,
						)}
					</div>
				))}
			<WordFilterList
				draft={draft}
				canTimeOut={canTimeOut}
				disabled={disabled}
				onChange={change}
				data-flx="soverix-automation.word-filter-editor.list"
			/>
			<Combobox
				label={automationText('wordsDefaultAction')}
				value={draft.action as string}
				options={actionOptions(canTimeOut || draft.action === 'timeout')}
				onChange={(action) => patch({action: action as SoverixWordFilterAction})}
				isSearchable={false}
				disabled={disabled}
				data-flx="soverix-automation.word-filter-editor.action"
			/>
			{ownActions > 0 && (
				<div className={styles.row} data-flx="soverix-automation.word-filter-editor.own-actions">
					<div className={styles.notice} role="note" data-flx="soverix-automation.word-filter-editor.own-actions-note">
						{`${automationText('wordsOwnAction')} ${ownActions}`}
					</div>
					<Button
						variant="secondary"
						small
						fitContent
						onClick={() =>
							change((current) => ({
								...current,
								entries: current.entries.map((entry) => ({...entry, action: null, timeout_minutes: null})),
							}))
						}
						disabled={disabled}
						data-flx="soverix-automation.word-filter-editor.own-actions-reset"
					>
						{automationText('wordsOwnActionReset')}
					</Button>
				</div>
			)}
			<WordFilterSanctions
				draft={draft}
				canTimeOut={canTimeOut}
				disabled={disabled}
				onChange={change}
				data-flx="soverix-automation.word-filter-editor.sanctions"
			/>
			<WordFilterWarnings
				guildId={guildId}
				// The ends of the warnings depend on the saved settings.
				key={JSON.stringify(saved.escalation)}
				allowed={access?.view ?? false}
				canReset={access?.manage ?? false}
				data-flx="soverix-automation.word-filter-editor.warnings"
			/>
			<WordFilterTimeouts
				guildId={guildId}
				allowed={access?.view ?? false}
				data-flx="soverix-automation.word-filter-editor.timeouts"
			/>
			<Switch
				label={automationText('wordsAccents')}
				description={automationText('wordsAccentsNote')}
				value={draft.accents}
				onChange={(accents) => patch({accents})}
				disabled={disabled}
				data-flx="soverix-automation.word-filter-editor.accents"
			/>
			<div className={styles.test} data-flx="soverix-automation.word-filter-editor.checks">
				<h3 className={styles.cardTitle} data-flx="soverix-automation.word-filter-editor.checks-title">
					{automationText('wordsChecks')}
				</h3>
				{SOVERIX_WORD_FILTER_CHECKS.map((key) => (
					<Switch
						key={key}
						label={automationText(`wordsChecks_${key}`)}
						description={automationText(`wordsChecksNote_${key}`)}
						value={draft[key]}
						onChange={(value) => patch({[key]: value})}
						disabled={disabled}
						data-flx="soverix-automation.word-filter-editor.check"
					/>
				))}
			</div>
			<WordFilterTest
				guildId={guildId}
				saved={saved}
				draft={draft}
				data-flx="soverix-automation.word-filter-editor.test"
			/>
			<WordFilterAllowed
				draft={draft}
				disabled={disabled}
				onChange={change}
				data-flx="soverix-automation.word-filter-editor.allowed"
			/>
			<WordFilterExemptions
				guildId={guildId}
				draft={draft}
				disabled={disabled}
				onChange={patch}
				data-flx="soverix-automation.word-filter-editor.exemptions"
			/>
			<Combobox<string | null>
				label={automationText('wordsLog')}
				value={draft.log_channel_id}
				options={targets.map(({id, name}) => ({value: id as string | null, label: name}))}
				onChange={(log_channel_id) => patch({log_channel_id})}
				placeholder={automationText('chooseChannel')}
				renderOption={renderChannelOption}
				isClearable
				disabled={disabled}
				data-flx="soverix-automation.word-filter-editor.log-channel"
			/>
			<div className={styles.muted} data-flx="soverix-automation.word-filter-editor.log-note">
				{automationText('wordsLogNote')}
			</div>
			<Switch
				label={automationText('wordsLogFull')}
				description={automationText('wordsLogFullNote')}
				value={draft.log_full_words}
				onChange={(log_full_words) => patch({log_full_words})}
				disabled={disabled}
				data-flx="soverix-automation.word-filter-editor.log-full"
			/>
		</section>
	);
});
