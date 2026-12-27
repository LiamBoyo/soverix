// SPDX-License-Identifier: AGPL-3.0-or-later

import Channels from '@app/features/channel/state/Channels';
import * as GuildCommands from '@app/features/guild/commands/GuildCommands';
import Guilds from '@app/features/guild/state/Guilds';
import styles from '@app/features/soverix_automation/Automation.module.css';
import AutomationAccess from '@app/features/soverix_automation/AutomationAccess';
import {AutomationApi, automationErrorText} from '@app/features/soverix_automation/AutomationApi';
import {AutomationCard, type AutomationCardId, focusOnMount} from '@app/features/soverix_automation/AutomationCard';
import {type AutomationDraft, AutomationMessageEditor} from '@app/features/soverix_automation/AutomationMessageEditor';
import {type AutomationTextKey, automationText} from '@app/features/soverix_automation/AutomationMessages';
import {AutomationTest} from '@app/features/soverix_automation/AutomationTest';
import {
	channelLinkText,
	type LinkableChannel,
	toEditorText,
	toStoredText,
} from '@app/features/soverix_automation/AutomationText';
import {AutoRoleEditor} from '@app/features/soverix_automation/AutoRoleEditor';
import {CaseSettingsEditor} from '@app/features/soverix_automation/CaseSettingsEditor';
import {ProtectionEditor} from '@app/features/soverix_automation/ProtectionEditor';
import {useAutoRole} from '@app/features/soverix_automation/UseAutoRole';
import {useCaseSettings} from '@app/features/soverix_automation/UseCaseSettings';
import {useProtection} from '@app/features/soverix_automation/UseProtection';
import {useWordFilter} from '@app/features/soverix_automation/UseWordFilter';
import {WordFilterEditor} from '@app/features/soverix_automation/WordFilterEditor';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import * as UnsavedChangesCommands from '@app/features/ui/commands/UnsavedChangesCommands';
import {Spinner} from '@app/features/ui/components/Spinner';
import {ArrowLeftIcon} from '@app/features/ui/icons/DirectionalIcons';
import {ChannelTypes} from '@fluxer/constants/src/ChannelConstants';
import {SystemChannelFlags} from '@fluxer/constants/src/GuildConstants';
import {
	SOVERIX_AUTOMATION_MODULES,
	SOVERIX_AUTOMATION_TEXT_MAX_LENGTH,
	type SoverixAutomationModule,
} from '@fluxer/constants/src/SoverixAutomationConstants';
import type {SoverixAutomationSettingsResponse} from '@fluxer/schema/src/domains/guild/SoverixAutomationSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useState} from 'react';

type Drafts = Record<SoverixAutomationModule, AutomationDraft>;

const TAB_ID = 'soverix_automation';
const TARGET_TYPES: ReadonlySet<number> = new Set([ChannelTypes.GUILD_TEXT, ChannelTypes.GUILD_ANNOUNCEMENT]);

/** What to say when the phrase bans of the instance refused to save something. */
const BLOCKED_TEXT: Partial<Record<AutomationCardId, AutomationTextKey>> = {
	words: 'wordsErrorBlocked',
	protection: 'protectionErrorBlocked',
};

function toDrafts(settings: SoverixAutomationSettingsResponse, links: ReadonlyArray<LinkableChannel>): Drafts {
	const draft = (module: SoverixAutomationModule): AutomationDraft => ({
		enabled: settings[module].enabled,
		channelId: settings[module].channel_id,
		text: toEditorText(settings[module].text, links),
	});
	return {welcome: draft('welcome'), goodbye: draft('goodbye')};
}

const sameDraft = (a: AutomationDraft, b: AutomationDraft) =>
	a.enabled === b.enabled && a.channelId === b.channelId && a.text === b.text;

/** The built-in example. It links the introduction and rules channels only when the community has them. */
function defaultWelcome(links: ReadonlyArray<LinkableChannel>): string {
	const find = (pattern: RegExp) => links.find((channel) => pattern.test(channel.name));
	const intro = find(/bemutatkoz|introduc/iu);
	const rules = find(/szab[aá]ly|rules/iu);
	let text = automationText('defaultWelcome');
	if (intro) text += `${automationText('defaultWelcomeIntro')} ${channelLinkText(intro, links)}`;
	if (rules) {
		const lead = automationText(intro ? 'defaultWelcomeAndRules' : 'defaultWelcomeRules');
		text += `${lead} ${channelLinkText(rules, links)}`;
	}
	return intro || rules ? `${text}.` : text;
}

const AutomationSettingsTab: React.FC<{guildId: string}> = observer(({guildId}) => {
	useLingui();
	const guild = Guilds.getGuild(guildId);
	const channels = Channels.getGuildChannels(guildId);
	const named = channels.filter((channel) => channel.name && channel.type !== ChannelTypes.GUILD_CATEGORY);
	const links: Array<LinkableChannel> = named.map(({id, name}) => ({id, name: name ?? ''}));
	const targets = links.filter((_channel, index) => TARGET_TYPES.has(named[index]!.type));
	const [settings, setSettings] = useState<SoverixAutomationSettingsResponse | null>(null);
	const [drafts, setDrafts] = useState<Drafts | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const [hidingBuiltIn, setHidingBuiltIn] = useState(false);
	const [open, setOpen] = useState<AutomationCardId | null>(null);
	const [lastOpen, setLastOpen] = useState<AutomationCardId | null>(null);
	const words = useWordFilter(guildId, AutomationAccess.wordFilter);
	const resetWords = words.reset;
	const protection = useProtection(guildId, AutomationAccess.protection);
	const resetProtection = protection.reset;
	const roles = useAutoRole(guildId, AutomationAccess.autoRole);
	const resetRoles = roles.reset;
	const cases = useCaseSettings(guildId, AutomationAccess.caseLog);
	const resetCases = cases.reset;
	const [tests, setTests] = useState<Record<SoverixAutomationModule, ReadonlyArray<string>>>({
		welcome: [],
		goodbye: [],
	});
	const show = (module: AutomationCardId) => {
		setOpen(module);
		setLastOpen(module);
	};
	useEffect(() => {
		let active = true;
		AutomationApi.settings(guildId).then(
			(loaded) => active && setSettings(loaded),
			(failure) => active && setError(automationErrorText(failure)),
		);
		return () => {
			active = false;
		};
	}, [guildId]);
	const saved = settings && toDrafts(settings, links);
	const shown = drafts ?? saved;
	const messagesChanged = Boolean(
		saved && drafts && SOVERIX_AUTOMATION_MODULES.some((module) => !sameDraft(drafts[module], saved[module])),
	);
	const changed = messagesChanged || roles.changed || words.changed || protection.changed || cases.changed;
	const stored = shown && {
		welcome: toStoredText(shown.welcome.text, links),
		goodbye: toStoredText(shown.goodbye.text, links),
	};
	const isInvalid = (module: SoverixAutomationModule) =>
		Boolean(stored?.[module].unknown) || (stored?.[module].text.length ?? 0) > SOVERIX_AUTOMATION_TEXT_MAX_LENGTH;
	const reset = useCallback(() => {
		setError(null);
		setDrafts(null);
		resetRoles();
		resetWords();
		resetProtection();
		resetCases();
	}, [resetRoles, resetWords, resetProtection, resetCases]);
	const save = async () => {
		if (!shown || !stored) return;
		// The problem may be on another page than the open one. Its editor shows what is wrong with the text.
		const changedModules = messagesChanged ? SOVERIX_AUTOMATION_MODULES : [];
		const invalid = changedModules.find(isInvalid);
		if (invalid) {
			show(invalid);
			return;
		}
		const incomplete = changedModules.find(
			(module) => shown[module].enabled && (!shown[module].channelId || !stored[module].text),
		);
		if (incomplete) {
			show(incomplete);
			setError(automationText('errorIncomplete'));
			return;
		}
		let step: AutomationCardId | null = null;
		setSaving(true);
		setError(null);
		try {
			const body = (module: SoverixAutomationModule) => ({
				enabled: shown[module].enabled,
				channel_id: shown[module].channelId,
				text: stored[module].text,
			});
			if (messagesChanged) {
				setSettings(await AutomationApi.save(guildId, {welcome: body('welcome'), goodbye: body('goodbye')}));
				setDrafts(null);
			}
			step = 'roles';
			if (roles.changed) await roles.save();
			step = 'words';
			if (words.changed) await words.save();
			step = 'protection';
			if (protection.changed) await protection.save();
			step = 'cases';
			if (cases.changed) await cases.save();
			ToastCommands.createToast({type: 'success', children: automationText('saved')});
		} catch (failure) {
			// The problem may be on another page than the open one.
			if (step !== null) show(step);
			setError(automationErrorText(failure, step ? BLOCKED_TEXT[step] : undefined));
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
			<div className={styles.error} role="alert" data-flx="soverix-automation.automation-settings-tab.load-error">
				{error}
			</div>
		) : (
			<Spinner data-flx="soverix-automation.automation-settings-tab.spinner" />
		);
	}
	const builtInShown =
		guild.systemChannelId !== null && (guild.systemChannelFlags & SystemChannelFlags.SUPPRESS_JOIN_NOTIFICATIONS) === 0;
	const hideBuiltIn = async () => {
		setHidingBuiltIn(true);
		try {
			await GuildCommands.update(guildId, {
				system_channel_flags: guild.systemChannelFlags | SystemChannelFlags.SUPPRESS_JOIN_NOTIFICATIONS,
			});
		} catch (failure) {
			setError(automationErrorText(failure));
		} finally {
			setHidingBuiltIn(false);
		}
	};
	const editor = (module: SoverixAutomationModule, children?: React.ReactNode) => (
		<AutomationMessageEditor
			guildId={guildId}
			module={module}
			draft={shown[module]}
			defaultText={module === 'welcome' ? defaultWelcome(links) : automationText('defaultGoodbye')}
			targets={targets}
			links={links}
			// The warnings are about the saved settings.
			warnings={
				saved && sameDraft(shown[module], saved[module])
					? settings.warnings.filter((warning) => warning.module === module)
					: []
			}
			disabled={saving}
			footer={
				<AutomationTest
					guildId={guildId}
					module={module}
					channelId={shown[module].channelId}
					text={toStoredText(shown[module].text, links).text}
					disabled={saving || isInvalid(module)}
					sent={tests[module]}
					onSentChange={(update) => setTests((current) => ({...current, [module]: update(current[module])}))}
					data-flx="soverix-automation.automation-settings-tab.test"
				/>
			}
			onChange={(patch) =>
				setDrafts((current) => {
					const base = current ?? shown;
					return {...base, [module]: {...base[module], ...patch}};
				})
			}
			data-flx="soverix-automation.automation-settings-tab.editor"
		>
			{children}
		</AutomationMessageEditor>
	);
	const builtInNotice = (
		<div className={styles.notice} role="status" data-flx="soverix-automation.automation-settings-tab.built-in">
			{automationText('builtInNotice')}
			<Button
				variant="secondary"
				small
				fitContent
				onClick={() => void hideBuiltIn()}
				submitting={hidingBuiltIn}
				data-flx="soverix-automation.automation-settings-tab.hide-built-in"
			>
				{automationText('builtInHide')}
			</Button>
		</div>
	);
	return (
		<div className={styles.form} data-flx="soverix-automation.automation-settings-tab.form">
			{open === null ? (
				<>
					<div className={styles.muted} data-flx="soverix-automation.automation-settings-tab.description">
						{automationText('tabDescription')}
					</div>
					<div className={styles.grid} data-flx="soverix-automation.automation-settings-tab.cards">
						{SOVERIX_AUTOMATION_MODULES.map((module) => (
							<AutomationCard
								key={module}
								module={module}
								enabled={shown[module].enabled}
								channelName={links.find((channel) => channel.id === shown[module].channelId)?.name ?? null}
								unsaved={Boolean(saved && !sameDraft(shown[module], saved[module]))}
								attention={
									isInvalid(module) ||
									(shown[module].enabled && settings.warnings.some((warning) => warning.module === module))
								}
								focused={module === lastOpen}
								onOpen={() => show(module)}
								data-flx="soverix-automation.automation-settings-tab.card"
							/>
						))}
						{AutomationAccess.autoRole && (
							<AutomationCard
								module="roles"
								enabled={roles.draft?.enabled ?? false}
								channelName={null}
								unsaved={roles.changed}
								attention={Boolean(roles.saved?.enabled && roles.saved.problems.length > 0)}
								focused={lastOpen === 'roles'}
								onOpen={() => show('roles')}
								data-flx="soverix-automation.automation-settings-tab.auto-role-card"
							/>
						)}
						{AutomationAccess.wordFilter && (
							<AutomationCard
								module="words"
								enabled={words.draft?.enabled ?? false}
								channelName={links.find((channel) => channel.id === words.draft?.log_channel_id)?.name ?? null}
								unsaved={words.changed}
								attention={Boolean(words.saved?.enabled && words.saved.warnings.includes('log_missing'))}
								focused={lastOpen === 'words'}
								onOpen={() => show('words')}
								data-flx="soverix-automation.automation-settings-tab.word-filter-card"
							/>
						)}
						{AutomationAccess.protection && (
							<AutomationCard
								module="protection"
								enabled={protection.draft?.enabled ?? false}
								channelName={links.find((channel) => channel.id === protection.draft?.log_channel_id)?.name ?? null}
								unsaved={protection.changed}
								attention={Boolean(protection.saved?.enabled && protection.saved.warnings.includes('log_missing'))}
								focused={lastOpen === 'protection'}
								onOpen={() => show('protection')}
								data-flx="soverix-automation.automation-settings-tab.protection-card"
							/>
						)}
						{AutomationAccess.caseLog && (
							<AutomationCard
								module="cases"
								enabled={cases.draft?.enabled ?? false}
								channelName={links.find((channel) => channel.id === cases.draft?.log_channel_id)?.name ?? null}
								unsaved={cases.changed}
								attention={Boolean(cases.saved?.enabled && cases.saved.warnings.includes('log_missing'))}
								focused={lastOpen === 'cases'}
								onOpen={() => show('cases')}
								data-flx="soverix-automation.automation-settings-tab.cases-card"
							/>
						)}
					</div>
				</>
			) : (
				<>
					<Button
						ref={focusOnMount}
						variant="secondary"
						small
						fitContent
						leftIcon={
							<ArrowLeftIcon size={remFromPx(16)} data-flx="soverix-automation.automation-settings-tab.back-icon" />
						}
						onClick={() => {
							setError(null);
							setOpen(null);
						}}
						data-flx="soverix-automation.automation-settings-tab.back"
					>
						{automationText('back')}
					</Button>
					{open === 'roles' && (
						<AutoRoleEditor
							guildId={guildId}
							state={roles}
							disabled={saving}
							data-flx="soverix-automation.automation-settings-tab.auto-role"
						/>
					)}
					{open === 'words' && (
						<WordFilterEditor
							guildId={guildId}
							state={words}
							targets={targets}
							disabled={saving}
							data-flx="soverix-automation.automation-settings-tab.word-filter"
						/>
					)}
					{open === 'protection' && (
						<ProtectionEditor
							guildId={guildId}
							state={protection}
							words={words}
							targets={targets}
							disabled={saving}
							data-flx="soverix-automation.automation-settings-tab.protection"
						/>
					)}
					{open === 'cases' && (
						<CaseSettingsEditor
							guildId={guildId}
							state={cases}
							targets={targets}
							disabled={saving}
							data-flx="soverix-automation.automation-settings-tab.cases"
						/>
					)}
					{(open === 'welcome' || open === 'goodbye') &&
						editor(open, open === 'welcome' && shown.welcome.enabled && builtInShown && builtInNotice)}
				</>
			)}
			{error && (
				<div className={styles.error} role="alert" data-flx="soverix-automation.automation-settings-tab.error">
					{error}
				</div>
			)}
			{(open !== null || changed) && (
				<div className={styles.row} data-flx="soverix-automation.automation-settings-tab.actions">
					<Button
						fitContent
						onClick={() => void save()}
						disabled={!changed}
						submitting={saving}
						data-flx="soverix-automation.automation-settings-tab.save"
					>
						{automationText('save')}
					</Button>
					{changed && (
						<Button
							variant="secondary"
							fitContent
							onClick={reset}
							disabled={saving}
							data-flx="soverix-automation.automation-settings-tab.reset"
						>
							{automationText('reset')}
						</Button>
					)}
				</div>
			)}
		</div>
	);
});

export default AutomationSettingsTab;
