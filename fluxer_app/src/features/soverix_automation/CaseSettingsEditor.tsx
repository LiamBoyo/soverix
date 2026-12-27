// SPDX-License-Identifier: AGPL-3.0-or-later

import {renderChannelOption} from '@app/features/channel/components/ChannelOptionLabel';
import Channels from '@app/features/channel/state/Channels';
import Guilds from '@app/features/guild/state/Guilds';
import styles from '@app/features/soverix_automation/Automation.module.css';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import type {LinkableChannel} from '@app/features/soverix_automation/AutomationText';
import {useCaseAccess} from '@app/features/soverix_automation/CaseAccess';
import {CaseList} from '@app/features/soverix_automation/CaseList';
import {CaseReasonsEditor} from '@app/features/soverix_automation/CaseReasonsEditor';
import type {CaseSettingsState} from '@app/features/soverix_automation/UseCaseSettings';
import {WordFilterChips} from '@app/features/soverix_automation/WordFilterList';
import {Button} from '@app/features/ui/button/Button';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {Spinner} from '@app/features/ui/components/Spinner';
import {
	SOVERIX_CASE_ACCESS_KEYS,
	SOVERIX_CASE_MAX_ACCESS_ROLES,
	SOVERIX_CASE_RETENTION_DAYS,
	type SoverixCaseAccessKey,
	type SoverixCaseRetentionDays,
} from '@fluxer/constants/src/SoverixCaseConstants';
import type {
	SoverixCaseSettings,
	SoverixCaseSettingsResponse,
} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

type LogReader = SoverixCaseSettingsResponse['log_readers'][number];

/** The roles that may warn but not see the history, and yet read about offences somewhere else. */
export function findCaseLeaks(
	{warn, view, manage}: SoverixCaseSettings['access'],
	readers: ReadonlyArray<LogReader>,
	/** The rows that are closed until somebody sets them again. */
	locked: ReadonlyArray<SoverixCaseAccessKey> = [],
): Array<LogReader> {
	const follows = (key: SoverixCaseAccessKey, ids: ReadonlyArray<string>) => ids.length === 0 && !locked.includes(key);
	return readers.filter(({role_id: id, can_time_out: canTimeOut}) => {
		if (!warn.includes(id)) return false;
		const byDefault = canTimeOut && (follows('view', view) || follows('manage', manage));
		return !byDefault && !view.includes(id) && !manage.includes(id);
	});
}

interface CaseSettingsEditorProps {
	guildId: string;
	state: CaseSettingsState;
	/** Channels that can hold the log. */
	targets: ReadonlyArray<LinkableChannel>;
	disabled: boolean;
}

export const CaseSettingsEditor: React.FC<CaseSettingsEditorProps> = observer(({guildId, state, targets, disabled}) => {
	useLingui();
	const reader = useCaseAccess(guildId);
	const {saved, draft, loadError, change} = state;
	if (!saved || !draft) {
		return loadError ? (
			<div className={styles.error} role="alert" data-flx="soverix-automation.case-settings-editor.load-error">
				{loadError}
			</div>
		) : (
			<Spinner data-flx="soverix-automation.case-settings-editor.spinner" />
		);
	}
	const roles = Guilds.getGuildRoles(guildId);
	const manageable = new Set(saved.manageable_role_ids);
	const roleName = (id: string) => roles.find((role) => role.id === id)?.name ?? automationText('wordsUnknown');
	const resetKeys = draft.reset_access ?? [];
	const locked = saved.locked_access.filter((key) => draft.access[key].length === 0 && !resetKeys.includes(key));
	const leaks = findCaseLeaks(draft.access, saved.log_readers, locked);
	return (
		<section className={styles.section} data-flx="soverix-automation.case-settings-editor.section">
			<div data-flx="soverix-automation.case-settings-editor.header">
				<h2 className={styles.title} data-flx="soverix-automation.case-settings-editor.title">
					{automationText('casesTitle')}
				</h2>
				<div className={styles.muted} data-flx="soverix-automation.case-settings-editor.description">
					{automationText('casesDescription')}
				</div>
			</div>
			<Switch
				label={automationText('casesEnable')}
				description={automationText('casesEnableNote')}
				value={draft.enabled}
				onChange={(enabled) => change({enabled})}
				disabled={disabled}
				data-flx="soverix-automation.case-settings-editor.enable"
			/>
			<Combobox
				label={automationText('casesRetention')}
				value={draft.retention_days as number}
				options={SOVERIX_CASE_RETENTION_DAYS.filter((days) => saved.can_shorten || days >= saved.retention_days).map(
					(days) => ({value: days as number, label: automationText(`casesRetention_${days}`)}),
				)}
				onChange={(days) => change({retention_days: days as SoverixCaseRetentionDays})}
				isSearchable={false}
				disabled={disabled}
				data-flx="soverix-automation.case-settings-editor.retention"
			/>
			<div className={styles.muted} data-flx="soverix-automation.case-settings-editor.retention-note">
				{[
					automationText('casesRetentionNote'),
					...(saved.can_shorten ? [] : [automationText('casesRetentionLocked')]),
				].join(' ')}
			</div>
			{draft.retention_days < saved.retention_days && (
				<div className={styles.notice} role="status" data-flx="soverix-automation.case-settings-editor.shorter">
					{automationText('casesRetentionShorter')}
				</div>
			)}
			{/* The warnings are about the saved settings. */}
			{draft.log_channel_id === saved.log_channel_id &&
				saved.warnings.map((warning) => (
					<div
						key={warning}
						className={styles.notice}
						role="status"
						data-flx="soverix-automation.case-settings-editor.warning"
					>
						{automationText(warning === 'log_public' ? 'casesWarn_log_public' : 'wordsWarn_log_missing')}
					</div>
				))}
			<Combobox<string | null>
				label={automationText('wordsLog')}
				value={draft.log_channel_id}
				options={targets.map(({id, name}) => ({value: id as string | null, label: name}))}
				onChange={(log_channel_id) => change({log_channel_id})}
				placeholder={automationText('chooseChannel')}
				renderOption={renderChannelOption}
				isClearable
				disabled={disabled}
				data-flx="soverix-automation.case-settings-editor.log-channel"
			/>
			<div className={styles.muted} data-flx="soverix-automation.case-settings-editor.log-note">
				{`${automationText('casesLogNote')} ${automationText('casesLogQuoteNote')}`}
			</div>
			<CaseReasonsEditor
				reasons={draft.reasons ?? []}
				disabled={disabled}
				onChange={(reasons) => change({reasons})}
				data-flx="soverix-automation.case-settings-editor.reasons"
			/>
			<div className={styles.test} data-flx="soverix-automation.case-settings-editor.access">
				<h3 className={styles.cardTitle} data-flx="soverix-automation.case-settings-editor.access-title">
					{automationText('casesAccess')}
				</h3>
				<div className={styles.notice} role="note" data-flx="soverix-automation.case-settings-editor.access-note">
					{automationText('casesAccessNote')}
				</div>
				{SOVERIX_CASE_ACCESS_KEYS.map((key) => {
					const ids = draft.access[key];
					const set = (next: Array<string>) => change({access: {...draft.access, [key]: next}});
					return (
						<div key={key} className={styles.section} data-flx="soverix-automation.case-settings-editor.access-row">
							<Combobox<string | null>
								label={automationText(`casesAccess_${key}`)}
								value={null}
								options={roles
									.filter(({id}) => manageable.has(id) && !ids.includes(id))
									.map(({id, name}) => ({value: id as string | null, label: name}))}
								onChange={(id) => id && set([...ids, id])}
								placeholder={automationText('wordsChooseRole')}
								disabled={disabled || ids.length >= SOVERIX_CASE_MAX_ACCESS_ROLES}
								data-flx="soverix-automation.case-settings-editor.access-role"
							/>
							<WordFilterChips
								items={ids.map((id) => ({id, label: roleName(id), fixed: !manageable.has(id)}))}
								disabled={disabled}
								onRemove={(id) => set(ids.filter((other) => other !== id))}
								data-flx="soverix-automation.case-settings-editor.access-chips"
							/>
							{locked.includes(key) && (
								<div
									className={styles.notice}
									role="status"
									data-flx="soverix-automation.case-settings-editor.access-locked"
								>
									{automationText('casesAccessLocked')}
									<Button
										variant="secondary"
										small
										fitContent
										onClick={() => change({reset_access: [...resetKeys, key]})}
										disabled={disabled}
										data-flx="soverix-automation.case-settings-editor.access-unlock"
									>
										{automationText('casesAccessUnlock')}
									</Button>
								</div>
							)}
							{ids.length === 0 && !locked.includes(key) && (
								<div className={styles.muted} data-flx="soverix-automation.case-settings-editor.access-empty">
									{automationText('casesAccessEmpty')}
								</div>
							)}
							{key === 'manage' && (
								<div className={styles.muted} data-flx="soverix-automation.case-settings-editor.access-includes">
									{automationText('casesAccessIncludes')}
								</div>
							)}
						</div>
					);
				})}
				{leaks.length > 0 && (
					<div className={styles.notice} role="status" data-flx="soverix-automation.case-settings-editor.leak">
						<div data-flx="soverix-automation.case-settings-editor.leak-text">
							{automationText('casesAccessLeak')}
							{leaks.map(({role_id: id, audit_log: auditLog, channel_ids: channelIds}) => {
								const places = channelIds.map((channel) => `#${Channels.getChannel(channel)?.name ?? channel}`);
								if (auditLog) places.push(automationText('casesAuditLog'));
								return (
									<div key={id} data-flx="soverix-automation.case-settings-editor.leak-role">
										{`${roleName(id)}: ${places.join(', ')}`}
									</div>
								);
							})}
						</div>
					</div>
				)}
			</div>
			<div className={styles.test} data-flx="soverix-automation.case-settings-editor.cases">
				<h3 className={styles.cardTitle} data-flx="soverix-automation.case-settings-editor.cases-title">
					{automationText('casesList')}
				</h3>
				{reader?.view ? (
					<CaseList guildId={guildId} data-flx="soverix-automation.case-settings-editor.list" />
				) : (
					reader && (
						<div className={styles.muted} data-flx="soverix-automation.case-settings-editor.cases-locked">
							{automationText('casesListLocked')}
						</div>
					)
				)}
			</div>
		</section>
	);
});
