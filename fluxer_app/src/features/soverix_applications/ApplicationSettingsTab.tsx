// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import {renderChannelOption} from '@app/features/channel/components/ChannelOptionLabel';
import Channels from '@app/features/channel/state/Channels';
import Guilds from '@app/features/guild/state/Guilds';
import {failureCode} from '@app/features/platform/utils/ResponseInspection';
import {ApplicationApi, applicationErrorText} from '@app/features/soverix_applications/ApplicationApi';
import {applicationText} from '@app/features/soverix_applications/ApplicationMessages';
import {
	type ApplicationSettingsDraft,
	findQuestionProblem,
	toSettingsDraft,
	toSettingsUpdate,
} from '@app/features/soverix_applications/ApplicationSettingsDraft';
import Applications from '@app/features/soverix_applications/Applications';
import styles from '@app/features/soverix_applications/Applications.module.css';
import {QuestionsEditor} from '@app/features/soverix_applications/QuestionsEditor';
import {ReviewersEditor} from '@app/features/soverix_applications/ReviewersEditor';
import {openReviewModal} from '@app/features/soverix_applications/ReviewModal';
import automationStyles from '@app/features/soverix_automation/Automation.module.css';
import Onboardings from '@app/features/soverix_onboarding/Onboardings';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import * as UnsavedChangesCommands from '@app/features/ui/commands/UnsavedChangesCommands';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {Spinner} from '@app/features/ui/components/Spinner';
import {RadioGroup} from '@app/features/ui/radio_group/RadioGroup';
import {ChannelTypes} from '@fluxer/constants/src/ChannelConstants';
import {GuildFeatures} from '@fluxer/constants/src/GuildConstants';
import {
	SoverixApplicationErrorCodes as Codes,
	SOVERIX_APPLICATION_LEFTOVERS,
	SOVERIX_APPLICATION_MAX_QUESTIONS,
	type SoverixApplicationLeftovers,
} from '@fluxer/constants/src/SoverixApplicationConstants';
import type {SoverixApplicationSettingsResponse} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';
import {useLingui} from '@lingui/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useRef, useState} from 'react';

const TAB_ID = 'soverix_applications';
const COOLDOWNS = [0, 1, 3, 7, 14, 30, 60, 90];

function cooldownText(days: number): string {
	if (days === 0) return applicationText('cooldown_0');
	return days === 1 ? applicationText('cooldown_one') : applicationText('cooldown_days', {days});
}

interface LeftoversModalProps {
	count: number;
	onChoose: (choice: SoverixApplicationLeftovers) => void;
}

const LeftoversModal: React.FC<LeftoversModalProps> = observer(({count, onChoose}) => {
	useLingui();
	const [choice, setChoice] = useState<SoverixApplicationLeftovers>('keep');
	return (
		<ConfirmModal
			title={applicationText('leftoversTitle')}
			description={
				<div className={automationStyles.section} data-flx="soverix-applications.leftovers-modal.section">
					<div data-flx="soverix-applications.leftovers-modal.text">{applicationText('leftoversText', {count})}</div>
					<RadioGroup<SoverixApplicationLeftovers>
						options={[...SOVERIX_APPLICATION_LEFTOVERS].reverse().map((value) => ({
							value,
							name: applicationText(`leftover_${value}`),
							desc: applicationText(`leftover_${value}_desc`),
						}))}
						value={choice}
						onChange={setChoice}
						aria-label={applicationText('leftoversTitle')}
						data-flx="soverix-applications.leftovers-modal.choice"
					/>
				</div>
			}
			primaryText={applicationText('turnOff')}
			primaryVariant="danger"
			onPrimary={() => onChoose(choice)}
			data-flx="soverix-applications.leftovers-modal.modal"
		/>
	);
});

const ApplicationSettingsTab: React.FC<{guildId: string}> = observer(({guildId}) => {
	useLingui();
	const guild = Guilds.getGuild(guildId);
	const [settings, setSettings] = useState<SoverixApplicationSettingsResponse | null>(null);
	const [draft, setDraft] = useState<ApplicationSettingsDraft | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [showProblems, setShowProblems] = useState(false);
	const [saving, setSaving] = useState(false);
	const formRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		let active = true;
		ApplicationApi.settings(guildId).then(
			(loaded) => active && setSettings(loaded),
			(failure) => active && setError(applicationErrorText(failure)),
		);
		return () => {
			active = false;
		};
	}, [guildId]);
	const saved = settings && toSettingsDraft(settings);
	const shown = draft ?? saved;
	const update = saved && draft ? toSettingsUpdate(draft, saved) : {};
	const changed = Object.keys(update).length > 0;
	const reset = useCallback(() => {
		setDraft(null);
		setError(null);
		setShowProblems(false);
	}, []);
	const send = async (leftovers?: SoverixApplicationLeftovers) => {
		setSaving(true);
		setError(null);
		try {
			setSettings(await ApplicationApi.save(guildId, {...update, ...(leftovers && {open_applications: leftovers})}));
			setDraft(null);
			setShowProblems(false);
			void Applications.ensure(0);
			ToastCommands.createToast({type: 'success', children: applicationText('saved')});
		} catch (failure) {
			setError(applicationErrorText(failure));
			if (failureCode(failure) === Codes.OPEN_LEFT) {
				await ApplicationApi.settings(guildId).then(setSettings, () => {});
			}
		} finally {
			setSaving(false);
		}
	};
	const save = async () => {
		if (!shown || !settings) return;
		const isEmpty = shown.enabled && shown.questions.length === 0;
		if (isEmpty || shown.questions.some(findQuestionProblem)) {
			setShowProblems(true);
			setError(applicationText(isEmpty ? 'q_none' : 'fixProblems'));
			// The bar with the other save button is far away from it.
			requestAnimationFrame(() => {
				const form = formRef.current;
				(form?.querySelector('[aria-invalid="true"]') ?? form?.querySelector('[role="alert"]'))?.scrollIntoView({
					block: 'center',
				});
			});
			return;
		}
		if (update.enabled !== false) return send();
		// Somebody may have applied since the tab was opened.
		const {open_count: count} = await ApplicationApi.settings(guildId).catch(() => settings);
		if (count === 0) return send();
		ModalCommands.push(
			modal(() => (
				<LeftoversModal
					count={count}
					onChoose={(choice) => void send(choice)}
					data-flx="soverix-applications.application-settings-tab.leftovers"
				/>
			)),
		);
	};
	useEffect(() => {
		UnsavedChangesCommands.setUnsavedChanges(TAB_ID, changed);
	}, [changed]);
	useEffect(() => {
		UnsavedChangesCommands.setTabData(TAB_ID, {onReset: reset, onSave: () => void save(), isSubmitting: saving});
	});
	useEffect(() => () => UnsavedChangesCommands.clearUnsavedChanges(TAB_ID), []);
	if (!guild || !settings || !shown) {
		return error ? (
			<div
				className={automationStyles.error}
				role="alert"
				data-flx="soverix-applications.application-settings-tab.load-error"
			>
				{error}
			</div>
		) : (
			<Spinner data-flx="soverix-applications.application-settings-tab.spinner" />
		);
	}
	const change = (patch: Partial<ApplicationSettingsDraft>) => {
		setDraft((current) => ({...(current ?? shown), ...patch}));
		setError(null);
	};
	const hasPreview = guild.features.has(GuildFeatures.VISITS_ENABLED);
	const warnings = [
		// This one changes on another tab.
		...settings.warnings.filter((code) => code !== 'preview_on'),
		...(hasPreview ? (['preview_on'] as const) : []),
	];
	const channels = Channels.getGuildChannels(guildId).filter(
		({id, type}) => type === ChannelTypes.GUILD_TEXT || id === shown.channelId,
	);
	const days = shown.cooldownDays;
	const cooldowns = COOLDOWNS.includes(days) ? COOLDOWNS : [...COOLDOWNS, days].sort((a, b) => a - b);
	return (
		<div ref={formRef} className={automationStyles.form} data-flx="soverix-applications.application-settings-tab.form">
			<div className={automationStyles.section} data-flx="soverix-applications.application-settings-tab.general">
				<div className={automationStyles.muted} data-flx="soverix-applications.application-settings-tab.description">
					{applicationText('tabDescription')}
					{Onboardings.enabled && ` ${applicationText('tabOnboarding')}`}
				</div>
				{!settings.available && (
					<div
						className={clsx(styles.note, styles.noteWarning)}
						role="note"
						data-flx="soverix-applications.application-settings-tab.unavailable"
					>
						{applicationText('unavailable')}
					</div>
				)}
				<Switch
					label={applicationText('enable')}
					description={applicationText('enableHint')}
					value={shown.enabled}
					onChange={(enabled) => change({enabled})}
					disabled={saving}
					data-flx="soverix-applications.application-settings-tab.enable"
				/>
				{shown.enabled &&
					warnings.map((code) => (
						<div
							key={code}
							className={clsx(styles.note, styles.noteWarning)}
							role="note"
							data-flx="soverix-applications.application-settings-tab.warning"
						>
							{applicationText(`warn_${code}`)}
						</div>
					))}
				{shown.enabled && !hasPreview && (
					<div className={automationStyles.muted} data-flx="soverix-applications.application-settings-tab.preview-off">
						{applicationText('previewOffNote')}
					</div>
				)}
				{(settings.enabled || settings.open_count > 0) && Applications.openCount(guildId) !== null && (
					<Button
						variant="secondary"
						fitContent
						onClick={() => openReviewModal(guildId)}
						data-flx="soverix-applications.application-settings-tab.open-page"
					>
						{applicationText('openPage', {count: Applications.openCount(guildId) ?? settings.open_count})}
					</Button>
				)}
			</div>
			<div className={automationStyles.section} data-flx="soverix-applications.application-settings-tab.questions">
				<h2 className={automationStyles.title} data-flx="soverix-applications.application-settings-tab.questions-title">
					{applicationText('questionsTitle')}
				</h2>
				<div className={automationStyles.muted} data-flx="soverix-applications.application-settings-tab.questions-hint">
					{applicationText('questionsHint', {max: SOVERIX_APPLICATION_MAX_QUESTIONS})}
				</div>
				<QuestionsEditor
					questions={shown.questions}
					showProblems={showProblems}
					disabled={saving}
					onChange={(questions) => change({questions})}
					data-flx="soverix-applications.application-settings-tab.questions-editor"
				/>
			</div>
			<div className={automationStyles.section} data-flx="soverix-applications.application-settings-tab.reviewers">
				<h2 className={automationStyles.title} data-flx="soverix-applications.application-settings-tab.reviewers-title">
					{applicationText('reviewersTitle')}
				</h2>
				<div className={automationStyles.muted} data-flx="soverix-applications.application-settings-tab.reviewers-hint">
					{applicationText('reviewersHint')}
				</div>
				<ReviewersEditor
					guildId={guildId}
					reviewerRoleIds={shown.reviewerRoleIds}
					reviewers={shown.reviewers}
					canChoose={settings.can_choose_reviewers}
					disabled={saving}
					onChange={change}
					data-flx="soverix-applications.application-settings-tab.reviewers-editor"
				/>
			</div>
			<div className={automationStyles.section} data-flx="soverix-applications.application-settings-tab.more">
				<h2 className={automationStyles.title} data-flx="soverix-applications.application-settings-tab.more-title">
					{applicationText('moreTitle')}
				</h2>
				<Combobox<number>
					label={applicationText('cooldown')}
					value={days}
					options={cooldowns.map((value) => ({value, label: cooldownText(value)}))}
					onChange={(cooldownDays) => change({cooldownDays})}
					isSearchable={false}
					disabled={saving}
					data-flx="soverix-applications.application-settings-tab.cooldown"
				/>
				<Combobox<string | null>
					label={applicationText('channel')}
					description={applicationText('channelHint')}
					value={shown.channelId}
					options={[
						{value: null, label: applicationText('channelNone')},
						...channels.map(({id, name}) => ({value: id as string | null, label: name ?? ''})),
					]}
					onChange={(channelId) => change({channelId})}
					renderOption={renderChannelOption}
					disabled={saving}
					data-flx="soverix-applications.application-settings-tab.channel"
				/>
			</div>
			{error && (
				<div
					className={automationStyles.error}
					role="alert"
					data-flx="soverix-applications.application-settings-tab.error"
				>
					{error}
				</div>
			)}
			<div className={automationStyles.row} data-flx="soverix-applications.application-settings-tab.actions">
				<Button
					fitContent
					onClick={() => void save()}
					disabled={!changed}
					submitting={saving}
					data-flx="soverix-applications.application-settings-tab.save"
				>
					{applicationText('save')}
				</Button>
				{changed && (
					<Button
						variant="secondary"
						fitContent
						onClick={reset}
						disabled={saving}
						data-flx="soverix-applications.application-settings-tab.reset"
					>
						{applicationText('reset')}
					</Button>
				)}
			</div>
		</div>
	);
});

export default ApplicationSettingsTab;
