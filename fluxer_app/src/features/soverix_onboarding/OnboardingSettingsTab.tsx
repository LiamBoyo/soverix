// SPDX-License-Identifier: AGPL-3.0-or-later

import Channels from '@app/features/channel/state/Channels';
import Guilds from '@app/features/guild/state/Guilds';
import Applications from '@app/features/soverix_applications/Applications';
import automationStyles from '@app/features/soverix_automation/Automation.module.css';
import type {LinkableChannel} from '@app/features/soverix_automation/AutomationText';
import {OnboardingApi, onboardingErrorText} from '@app/features/soverix_onboarding/OnboardingApi';
import {
	findSectionProblem,
	isSameOnboarding,
	moveItem,
	type OnboardingDraft,
	type SectionDraft,
	toOnboardingDraft,
	toOnboardingUpdate,
} from '@app/features/soverix_onboarding/OnboardingDraft';
import {onboardingText} from '@app/features/soverix_onboarding/OnboardingMessages';
import {OnboardingPreview} from '@app/features/soverix_onboarding/OnboardingPreview';
import {OnboardingSectionEditor} from '@app/features/soverix_onboarding/OnboardingSectionEditor';
import Onboardings from '@app/features/soverix_onboarding/Onboardings';
import homeStyles from '@app/features/soverix_server_home/ServerHome.module.css';
import {BannerEditor} from '@app/features/soverix_server_home/ServerHomeCoverEditor';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import * as UnsavedChangesCommands from '@app/features/ui/commands/UnsavedChangesCommands';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {Spinner} from '@app/features/ui/components/Spinner';
import {ChannelTypes} from '@fluxer/constants/src/ChannelConstants';
import type {SoverixOnboardingSectionType} from '@fluxer/constants/src/SoverixOnboardingConstants';
import type {SoverixOnboardingSettingsResponse} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useState} from 'react';

const TAB_ID = 'soverix_onboarding';

const OnboardingSettingsTab: React.FC<{guildId: string}> = observer(({guildId}) => {
	useLingui();
	const guild = Guilds.getGuild(guildId);
	const channels: Array<LinkableChannel> = Channels.getGuildChannels(guildId).flatMap(({id, name, type}) =>
		name && type !== ChannelTypes.GUILD_CATEGORY ? [{id, name}] : [],
	);
	const [settings, setSettings] = useState<SoverixOnboardingSettingsResponse | null>(null);
	const [draft, setDraft] = useState<OnboardingDraft | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [showProblems, setShowProblems] = useState(false);
	const [saving, setSaving] = useState(false);
	useEffect(() => {
		let active = true;
		OnboardingApi.settings(guildId).then(
			(loaded) => active && setSettings(loaded),
			(failure) => active && setError(onboardingErrorText(failure)),
		);
		return () => {
			active = false;
		};
	}, [guildId]);
	const saved = settings && toOnboardingDraft(settings, channels);
	const shown = draft ?? saved;
	const changed = Boolean(saved && draft && !isSameOnboarding(draft, saved, channels));
	const reset = useCallback(() => {
		setDraft(null);
		setError(null);
		setShowProblems(false);
	}, []);
	const save = async () => {
		if (!shown) return;
		const problems = shown.sections.map((section) => findSectionProblem(section, channels));
		const problem = problems.find((found) => found !== null);
		if (problem) {
			// The editor of a step is only there when the step is on.
			setDraft({
				...shown,
				sections: shown.sections.map((section, index) => (problems[index] ? {...section, enabled: true} : section)),
			});
			setShowProblems(true);
			setError(onboardingText(problem));
			return;
		}
		setSaving(true);
		setError(null);
		try {
			setSettings(await OnboardingApi.save(guildId, toOnboardingUpdate(shown, channels)));
			setDraft(null);
			setShowProblems(false);
			void Onboardings.ensure(0);
			ToastCommands.createToast({type: 'success', children: onboardingText('saved')});
		} catch (failure) {
			setError(onboardingErrorText(failure));
		} finally {
			setSaving(false);
		}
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
				data-flx="soverix-onboarding.onboarding-settings-tab.load-error"
			>
				{error}
			</div>
		) : (
			<Spinner data-flx="soverix-onboarding.onboarding-settings-tab.spinner" />
		);
	}
	const change = (patch: Partial<OnboardingDraft>) => setDraft((current) => ({...(current ?? shown), ...patch}));
	const changeSection = (type: SoverixOnboardingSectionType, patch: Partial<SectionDraft>) =>
		setDraft((current) => {
			const base = current ?? shown;
			return {
				...base,
				sections: base.sections.map((section) => (section.type === type ? {...section, ...patch} : section)),
			};
		});
	const warningsOf = (type: SoverixOnboardingSectionType): Array<string> =>
		settings.warnings.flatMap((warning) => {
			switch (warning.code) {
				case 'rules_empty':
					return type === 'rules' ? [onboardingText('warn_rules_empty')] : [];
				case 'roles_off':
				case 'roles_empty':
					return type === 'roles' ? [onboardingText(`warn_${warning.code}`)] : [];
				case 'channel_missing':
					return type === 'channels' ? [onboardingText('warn_channel_missing')] : [];
				case 'channel_hidden': {
					const name = channels.find(({id}) => id === warning.channel_id)?.name;
					return type === 'channels' ? [`${onboardingText('warn_channel_hidden')} #${name ?? warning.channel_id}`] : [];
				}
				case 'content_blocked':
					return type === warning.type ? [onboardingText('warn_content_blocked')] : [];
				default:
					return [];
			}
		});
	return (
		<div className={automationStyles.form} data-flx="soverix-onboarding.onboarding-settings-tab.form">
			<div className={automationStyles.section} data-flx="soverix-onboarding.onboarding-settings-tab.general">
				<div className={automationStyles.muted} data-flx="soverix-onboarding.onboarding-settings-tab.description">
					{onboardingText('tabDescription')}
					{Applications.enabled && ` ${onboardingText('tabApplications')}`}
				</div>
				<Switch
					label={onboardingText('enable')}
					description={onboardingText('enableHint')}
					value={shown.enabled}
					onChange={(enabled) => change({enabled})}
					disabled={saving}
					data-flx="soverix-onboarding.onboarding-settings-tab.enable"
				/>
			</div>
			<div className={automationStyles.section} data-flx="soverix-onboarding.onboarding-settings-tab.sections">
				<h2 className={automationStyles.title} data-flx="soverix-onboarding.onboarding-settings-tab.sections-title">
					{onboardingText('sectionsTitle')}
				</h2>
				<ol className={homeStyles.plainList} data-flx="soverix-onboarding.onboarding-settings-tab.sections-list">
					{shown.sections.map((section, index) => (
						<OnboardingSectionEditor
							key={section.type}
							guild={guild}
							section={section}
							channels={channels}
							warnings={warningsOf(section.type)}
							index={index}
							count={shown.sections.length}
							showProblems={showProblems}
							disabled={saving}
							onChange={(patch) => changeSection(section.type, patch)}
							onMove={(step) => change({sections: moveItem(shown.sections, index, step)})}
							data-flx="soverix-onboarding.onboarding-settings-tab.section"
						>
							{section.type === 'intro' && (
								<BannerEditor
									hint={onboardingText('imageHint')}
									hasImage={settings.image !== null}
									disabled={saving}
									upload={async (image) => setSettings(await OnboardingApi.uploadImage(guildId, image))}
									remove={async () => setSettings(await OnboardingApi.removeImage(guildId))}
									errorText={onboardingErrorText}
									data-flx="soverix-onboarding.onboarding-settings-tab.image"
								/>
							)}
						</OnboardingSectionEditor>
					))}
				</ol>
			</div>
			<div className={automationStyles.section} data-flx="soverix-onboarding.onboarding-settings-tab.preview-section">
				<OnboardingPreview
					guildId={guildId}
					draft={shown}
					channels={channels}
					image={settings.image}
					data-flx="soverix-onboarding.onboarding-settings-tab.preview"
				/>
			</div>
			{error && (
				<div
					className={automationStyles.error}
					role="alert"
					data-flx="soverix-onboarding.onboarding-settings-tab.error"
				>
					{error}
				</div>
			)}
			<div className={automationStyles.row} data-flx="soverix-onboarding.onboarding-settings-tab.actions">
				<Button
					fitContent
					onClick={() => void save()}
					disabled={!changed}
					submitting={saving}
					data-flx="soverix-onboarding.onboarding-settings-tab.save"
				>
					{onboardingText('save')}
				</Button>
				{changed && (
					<Button
						variant="secondary"
						fitContent
						onClick={reset}
						disabled={saving}
						data-flx="soverix-onboarding.onboarding-settings-tab.reset"
					>
						{onboardingText('reset')}
					</Button>
				)}
			</div>
		</div>
	);
});

export default OnboardingSettingsTab;
