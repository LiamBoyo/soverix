// SPDX-License-Identifier: AGPL-3.0-or-later

import {renderChannelOption} from '@app/features/channel/components/ChannelOptionLabel';
import Permission from '@app/features/permissions/state/Permission';
import styles from '@app/features/soverix_automation/Automation.module.css';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import type {LinkableChannel} from '@app/features/soverix_automation/AutomationText';
import {useCaseAccess} from '@app/features/soverix_automation/CaseAccess';
import type {ProtectionDraft} from '@app/features/soverix_automation/ProtectionDraft';
import {
	ProtectionEntries,
	ProtectionNumber,
	ProtectionRuleCard,
} from '@app/features/soverix_automation/ProtectionRules';
import {ProtectionTest} from '@app/features/soverix_automation/ProtectionTest';
import type {ProtectionState} from '@app/features/soverix_automation/UseProtection';
import type {WordFilterState} from '@app/features/soverix_automation/UseWordFilter';
import {durationText, timeoutOptions} from '@app/features/soverix_automation/WordFilterDuration';
import {WordFilterExemptions} from '@app/features/soverix_automation/WordFilterExemptions';
import {WordFilterEscalation} from '@app/features/soverix_automation/WordFilterSanctions';
import {WordFilterTimeouts} from '@app/features/soverix_automation/WordFilterTimeouts';
import {WordFilterWarnings} from '@app/features/soverix_automation/WordFilterWarnings';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {Spinner} from '@app/features/ui/components/Spinner';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {
	SOVERIX_PROTECTION_PAGE_MODES,
	type SoverixProtectionPageMode,
} from '@fluxer/constants/src/SoverixProtectionConstants';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

interface ProtectionEditorProps {
	guildId: string;
	state: ProtectionState;
	/** The word filter holds what warnings lead to, for both. */
	words: WordFilterState;
	/** Channels that can hold the log. */
	targets: ReadonlyArray<LinkableChannel>;
	disabled: boolean;
}

export const ProtectionEditor: React.FC<ProtectionEditorProps> = observer(
	({guildId, state, words, targets, disabled}) => {
		useLingui();
		const access = useCaseAccess(guildId);
		const {saved, draft, loadError, change} = state;
		if (!saved || !draft) {
			return loadError ? (
				<div className={styles.error} role="alert" data-flx="soverix-automation.protection-editor.load-error">
					{loadError}
				</div>
			) : (
				<Spinner data-flx="soverix-automation.protection-editor.spinner" />
			);
		}
		const canTimeOut = Permission.can(Permissions.MODERATE_MEMBERS, {guildId});
		const patch = (values: Partial<ProtectionDraft>) => change((current) => ({...current, ...values}));
		const part = {draft, disabled, onChange: change};
		const ruleProps = {...part, canTimeOut};
		const {flood, repeat, mentions, pages} = draft;
		const escalation = words.saved?.escalation ?? saved.escalation;
		const pageList = pages.mode === 'blocklist' ? 'blocked' : 'allowed';
		return (
			<section className={styles.section} data-flx="soverix-automation.protection-editor.section">
				<div data-flx="soverix-automation.protection-editor.header">
					<h2 className={styles.title} data-flx="soverix-automation.protection-editor.title">
						{automationText('protectionTitle')}
					</h2>
					<div className={styles.muted} data-flx="soverix-automation.protection-editor.description">
						{automationText('protectionDescription')}
					</div>
				</div>
				<Switch
					label={automationText('protectionEnable')}
					value={draft.enabled}
					onChange={(enabled) => patch({enabled})}
					disabled={disabled}
					data-flx="soverix-automation.protection-editor.enable"
				/>
				{/* The warnings are about the saved settings. */}
				{draft.log_channel_id === saved.log_channel_id &&
					saved.warnings.map((warning) => (
						<div
							key={warning}
							className={styles.notice}
							role="status"
							data-flx="soverix-automation.protection-editor.warning"
						>
							{automationText(warning === 'log_public' ? 'protectionWarn_log_public' : 'wordsWarn_log_missing')}
						</div>
					))}
				<h3 className={styles.cardTitle} data-flx="soverix-automation.protection-editor.spam-title">
					{automationText('protectionSpam')}
				</h3>
				<div className={styles.muted} data-flx="soverix-automation.protection-editor.spam-note">
					{automationText('protectionSpamNote')}
				</div>
				<ProtectionRuleCard {...ruleProps} rule="flood" data-flx="soverix-automation.protection-editor.flood">
					<div className={styles.wordRow} data-flx="soverix-automation.protection-editor.flood-numbers">
						<ProtectionNumber
							name="flood_messages"
							value={flood.messages}
							disabled={disabled}
							onChange={(messages) => patch({flood: {...flood, messages}})}
							data-flx="soverix-automation.protection-editor.flood-messages"
						/>
						<ProtectionNumber
							name="flood_seconds"
							value={flood.seconds}
							disabled={disabled}
							onChange={(seconds) => patch({flood: {...flood, seconds}})}
							data-flx="soverix-automation.protection-editor.flood-seconds"
						/>
					</div>
				</ProtectionRuleCard>
				<ProtectionRuleCard {...ruleProps} rule="repeat" data-flx="soverix-automation.protection-editor.repeat">
					<div className={styles.wordRow} data-flx="soverix-automation.protection-editor.repeat-numbers">
						<ProtectionNumber
							name="repeat_count"
							value={repeat.count}
							disabled={disabled}
							onChange={(count) => patch({repeat: {...repeat, count}})}
							data-flx="soverix-automation.protection-editor.repeat-count"
						/>
						<ProtectionNumber
							name="repeat_seconds"
							value={repeat.seconds}
							disabled={disabled}
							onChange={(seconds) => patch({repeat: {...repeat, seconds}})}
							data-flx="soverix-automation.protection-editor.repeat-seconds"
						/>
						<ProtectionNumber
							name="repeat_min_length"
							value={repeat.min_length}
							disabled={disabled}
							onChange={(min_length) => patch({repeat: {...repeat, min_length}})}
							data-flx="soverix-automation.protection-editor.repeat-min-length"
						/>
					</div>
				</ProtectionRuleCard>
				<ProtectionRuleCard {...ruleProps} rule="mentions" data-flx="soverix-automation.protection-editor.mentions">
					<ProtectionNumber
						name="mentions_max"
						value={mentions.max}
						disabled={disabled}
						onChange={(max) => patch({mentions: {...mentions, max}})}
						data-flx="soverix-automation.protection-editor.mentions-max"
					/>
				</ProtectionRuleCard>
				<h3 className={styles.cardTitle} data-flx="soverix-automation.protection-editor.links-title">
					{automationText('protectionLinks')}
				</h3>
				<ProtectionRuleCard {...ruleProps} rule="invites" data-flx="soverix-automation.protection-editor.invites">
					<ProtectionEntries {...part} list="partners" data-flx="soverix-automation.protection-editor.partners" />
				</ProtectionRuleCard>
				<ProtectionRuleCard {...ruleProps} rule="pages" data-flx="soverix-automation.protection-editor.pages">
					<Combobox
						label={automationText('protectionMode')}
						value={pages.mode as string}
						options={SOVERIX_PROTECTION_PAGE_MODES.map((mode) => ({
							value: mode as string,
							label: automationText(`protectionMode_${mode}`),
						}))}
						onChange={(mode) => patch({pages: {...pages, mode: mode as SoverixProtectionPageMode}})}
						isSearchable={false}
						disabled={disabled}
						data-flx="soverix-automation.protection-editor.page-mode"
					/>
					<ProtectionEntries
						{...part}
						key={pageList}
						list={pageList}
						data-flx="soverix-automation.protection-editor.page-list"
					/>
				</ProtectionRuleCard>
				<ProtectionTest
					guildId={guildId}
					saved={saved}
					draft={draft}
					data-flx="soverix-automation.protection-editor.test"
				/>
				<div className={styles.test} data-flx="soverix-automation.protection-editor.sanctions">
					<h3 className={styles.cardTitle} data-flx="soverix-automation.protection-editor.sanctions-title">
						{automationText('wordsSanctions')}
					</h3>
					<div className={styles.muted} data-flx="soverix-automation.protection-editor.sanctions-note">
						{automationText('protectionSanctionsNote')}
					</div>
					{!canTimeOut && (
						<div className={styles.notice} role="note" data-flx="soverix-automation.protection-editor.locked">
							{automationText('wordsTimeoutLocked')}
						</div>
					)}
					<Combobox
						label={automationText('wordsTimeoutLength')}
						value={String(draft.timeout_minutes)}
						options={timeoutOptions(draft.timeout_minutes)}
						onChange={(value) => patch({timeout_minutes: Number(value)})}
						isSearchable={false}
						disabled={disabled || !canTimeOut}
						data-flx="soverix-automation.protection-editor.timeout"
					/>
					{words.draft ? (
						<WordFilterEscalation
							escalation={words.draft.escalation}
							canTimeOut={canTimeOut}
							disabled={disabled}
							onChange={words.change}
							data-flx="soverix-automation.protection-editor.escalation"
						/>
					) : (
						<div className={styles.notice} role="note" data-flx="soverix-automation.protection-editor.escalation-fixed">
							{escalation.enabled
								? [
										automationText('protectionEscalationFixed'),
										`${automationText('wordsEscalationWarnings')}: ${escalation.warnings}.`,
										`${automationText('wordsEscalationHours')}: ${durationText(escalation.hours * 60)}.`,
										`${automationText('wordsEscalationTimeout')}: ${durationText(escalation.timeout_minutes)}.`,
									].join(' ')
								: automationText('protectionEscalationOff')}
						</div>
					)}
				</div>
				<WordFilterWarnings
					guildId={guildId}
					// The ends of the warnings depend on the saved settings.
					key={JSON.stringify(escalation)}
					allowed={access?.view ?? false}
					canReset={access?.manage ?? false}
					data-flx="soverix-automation.protection-editor.warnings"
				/>
				<WordFilterTimeouts
					guildId={guildId}
					allowed={access?.view ?? false}
					data-flx="soverix-automation.protection-editor.timeouts"
				/>
				<WordFilterExemptions
					guildId={guildId}
					draft={draft}
					disabled={disabled}
					onChange={patch}
					data-flx="soverix-automation.protection-editor.exemptions"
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
					data-flx="soverix-automation.protection-editor.log-channel"
				/>
				<div className={styles.muted} data-flx="soverix-automation.protection-editor.log-note">
					{automationText('protectionLogNote')}
				</div>
			</section>
		);
	},
);
