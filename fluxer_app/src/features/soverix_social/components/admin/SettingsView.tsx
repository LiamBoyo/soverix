// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SettingsTabContainer,
	SettingsTabContent,
	SettingsTabSection,
} from '@app/features/app/components/dialogs/shared/SettingsTabLayout';
import {SocialApi, type SocialSetting} from '@app/features/soverix_social/api/SocialApi';
import {ErrorLine, Loading} from '@app/features/soverix_social/components/admin/AdminShared';
import styles from '@app/features/soverix_social/components/admin/SocialAdmin.module.css';
import {describeSocialError} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import * as UnsavedChangesCommands from '@app/features/ui/commands/UnsavedChangesCommands';
import {Input} from '@app/features/ui/components/form/FormInput';
import {Tooltip} from '@app/features/ui/tooltip/Tooltip';
import type {MessageDescriptor} from '@lingui/core';
import {useLingui} from '@lingui/react/macro';
import {ArrowCounterClockwiseIcon} from '@phosphor-icons/react';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';

export interface SettingMeta {
	readonly label: MessageDescriptor;
	readonly unit: MessageDescriptor;
}

export const CONTENT_SETTINGS: Readonly<Record<string, SettingMeta>> = {
	post_max_length: {label: S.settingPostMaxLength, unit: S.unitCharacters},
	comment_max_length: {label: S.settingCommentMaxLength, unit: S.unitCharacters},
	max_media_per_post: {label: S.settingMaxMedia, unit: S.unitCount},
	max_revisions_per_post: {label: S.settingMaxRevisions, unit: S.unitCount},
	poll_option_max_length: {label: S.settingPollOptionMaxLength, unit: S.unitCharacters},
};

export const LIMIT_SETTINGS: Readonly<Record<string, SettingMeta>> = {
	rate_posts_per_hour: {label: S.settingRatePosts, unit: S.unitPerHour},
	rate_comments_per_10_minutes: {label: S.settingRateComments, unit: S.unitPer10Minutes},
	rate_likes_per_minute: {label: S.settingRateLikes, unit: S.unitPerMinute},
	rate_edits_per_hour: {label: S.settingRateEdits, unit: S.unitPerHour},
	rate_votes_per_hour: {label: S.settingRateVotes, unit: S.unitPerHour},
	rate_reports_per_hour: {label: S.settingRateReports, unit: S.unitPerHour},
	rate_moderation_per_hour: {label: S.settingRateModeration, unit: S.unitPerHour},
};

function parse(value: string): number | null {
	if (!/^\d+$/.test(value.trim())) return null;
	return Number(value.trim());
}

const SettingRow = ({
	setting,
	meta,
	draft,
	onChange,
}: {
	setting: SocialSetting;
	meta: SettingMeta;
	draft: string;
	onChange: (value: string) => void;
}) => {
	const {i18n} = useLingui();
	const parsed = parse(draft);
	const invalid = parsed === null || parsed < setting.min || parsed > setting.max;
	// "Modified" compares with the env default, as the admin sees it right now (saved or not).
	const modified = parsed !== null && parsed !== setting.default;
	const label = i18n._(meta.label);
	const resetLabel = i18n._(S.adminResetToDefault, {value: setting.default});
	return (
		<div className={styles.settingRow} data-flx="soverix-social.admin.setting-row">
			<div className={styles.settingText} data-flx="soverix-social.admin.setting-row.text">
				<span className={styles.settingLabel} data-flx="soverix-social.admin.setting-row.label">
					{label}
					{modified && (
						<span className={styles.modifiedDot} data-flx="soverix-social.admin.setting-row.modified">
							{i18n._(S.adminModified)}
						</span>
					)}
				</span>
				<span className={styles.muted} data-flx="soverix-social.admin.setting-row.hint">
					{i18n._(S.adminSettingDefault, {value: setting.default, min: setting.min, max: setting.max})}
				</span>
			</div>
			<div className={styles.settingControl} data-flx="soverix-social.admin.setting-row.control">
				<div className={styles.settingInput} data-flx="soverix-social.admin.setting-row.input-wrap">
					<Input
						type="text"
						inputMode="numeric"
						value={draft}
						onChange={(event) => onChange(event.target.value)}
						aria-label={label}
						aria-invalid={invalid}
						error={invalid ? i18n._(S.adminSettingInvalid, {min: setting.min, max: setting.max}) : null}
						rightElement={
							<span className={styles.unit} data-flx="soverix-social.admin.setting-row.unit">
								{i18n._(meta.unit)}
							</span>
						}
						data-flx="soverix-social.admin.setting-row.input"
					/>
				</div>
				<Tooltip text={resetLabel} data-flx="soverix-social.admin.setting-row.reset-tooltip">
					<button
						type="button"
						className={clsx(styles.resetButton, !modified && styles.resetHidden)}
						onClick={() => onChange(String(setting.default))}
						aria-label={resetLabel}
						aria-hidden={!modified}
						tabIndex={modified ? 0 : -1}
						data-flx="soverix-social.admin.setting-row.reset"
					>
						<ArrowCounterClockwiseIcon
							size={remFromPx(16)}
							weight="bold"
							data-flx="soverix-social.admin.setting-row.reset-icon"
						/>
					</button>
				</Tooltip>
			</div>
		</div>
	);
};

/**
 * Runtime limits. Edits collect in a draft; the Fluxer unsaved-changes bar of the settings header
 * (UnsavedChanges, keyed by this tab) saves them in one PATCH or resets them.
 */
export const SettingsView = observer(({tabId}: {tabId: string}) => {
	const {i18n} = useLingui();
	const [settings, setSettings] = useState<ReadonlyArray<SocialSetting> | null>(null);
	const [error, setError] = useState<unknown>(null);
	const [drafts, setDrafts] = useState<Record<string, string>>({});
	const [saving, setSaving] = useState(false);

	useEffect(() => {
		SocialApi.mod
			.settings()
			.then((result) => setSettings(result.settings))
			.catch(setError);
	}, []);

	const changes = useMemo(() => {
		const out: Record<string, number | null> = {};
		for (const setting of settings ?? []) {
			const draft = drafts[setting.key];
			if (draft === undefined) continue;
			const value = parse(draft);
			if (value === setting.value) continue;
			// Back to the env default means removing the override.
			out[setting.key] = value === setting.default ? null : value;
		}
		return out;
	}, [drafts, settings]);
	const invalid = (settings ?? []).some((setting) => {
		const draft = drafts[setting.key];
		if (draft === undefined) return false;
		const value = parse(draft);
		return value === null || value < setting.min || value > setting.max;
	});
	const dirty = Object.keys(changes).length > 0 || invalid;

	const reset = useCallback(() => setDrafts({}), []);
	const saveRef = useRef<() => void>(() => undefined);
	saveRef.current = () => {
		if (invalid || Object.keys(changes).length === 0) return;
		setSaving(true);
		SocialApi.mod
			.updateSettings(changes)
			.then((result) => {
				setSettings(result.settings);
				setDrafts({});
				ToastCommands.success(i18n._(S.modSaved));
			})
			.catch((reason: unknown) => ToastCommands.error(describeSocialError(i18n, reason)))
			.finally(() => setSaving(false));
	};

	useEffect(() => {
		UnsavedChangesCommands.setUnsavedChanges(tabId, dirty);
		UnsavedChangesCommands.setTabData(tabId, {
			onReset: reset,
			onSave: () => saveRef.current(),
			isSubmitting: saving,
		});
	}, [tabId, dirty, saving, reset]);
	useEffect(() => () => UnsavedChangesCommands.clearUnsavedChanges(tabId), [tabId]);

	const section = (metas: Readonly<Record<string, SettingMeta>>) =>
		(settings ?? [])
			.filter((setting) => metas[setting.key] !== undefined)
			.map((setting) => (
				<SettingRow
					key={setting.key}
					setting={setting}
					meta={metas[setting.key]}
					draft={drafts[setting.key] ?? String(setting.value)}
					onChange={(value) => setDrafts((current) => ({...current, [setting.key]: value}))}
					data-flx="soverix-social.admin.settings-view.setting-row"
				/>
			));

	return (
		<SettingsTabContainer data-flx="soverix-social.admin.settings-view.container">
			<SettingsTabContent data-flx="soverix-social.admin.settings-view.content">
				<p className={styles.intro} data-flx="soverix-social.admin.settings-view.intro">
					{i18n._(S.adminSettingsDescription)}
				</p>
				{error !== null && <ErrorLine error={error} data-flx="soverix-social.admin.settings-view.error" />}
				{settings === null && error === null && <Loading data-flx="soverix-social.admin.settings-view.loading" />}
				{settings !== null && (
					<>
						<SettingsTabSection
							title={i18n._(S.adminSectionContent)}
							description={i18n._(S.adminSectionContentDescription)}
							data-flx="soverix-social.admin.settings-view.content-section"
						>
							{section(CONTENT_SETTINGS)}
						</SettingsTabSection>
						<SettingsTabSection
							title={i18n._(S.adminSectionLimits)}
							description={i18n._(S.adminSectionLimitsDescription)}
							data-flx="soverix-social.admin.settings-view.limits-section"
						>
							{section(LIMIT_SETTINGS)}
						</SettingsTabSection>
					</>
				)}
			</SettingsTabContent>
		</SettingsTabContainer>
	);
});
