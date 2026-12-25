// SPDX-License-Identifier: AGPL-3.0-or-later

import Channels from '@app/features/channel/state/Channels';
import * as GuildCommands from '@app/features/guild/commands/GuildCommands';
import Guilds from '@app/features/guild/state/Guilds';
import styles from '@app/features/soverix_automation/Automation.module.css';
import {AutomationApi, automationErrorText} from '@app/features/soverix_automation/AutomationApi';
import {type AutomationDraft, AutomationMessageEditor} from '@app/features/soverix_automation/AutomationMessageEditor';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {
	channelLinkText,
	type LinkableChannel,
	toEditorText,
	toStoredText,
} from '@app/features/soverix_automation/AutomationText';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import * as UnsavedChangesCommands from '@app/features/ui/commands/UnsavedChangesCommands';
import {Spinner} from '@app/features/ui/components/Spinner';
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
	const changed = Boolean(
		saved && drafts && SOVERIX_AUTOMATION_MODULES.some((module) => !sameDraft(drafts[module], saved[module])),
	);
	const stored = shown && {
		welcome: toStoredText(shown.welcome.text, links),
		goodbye: toStoredText(shown.goodbye.text, links),
	};
	const invalid = Boolean(
		stored &&
			SOVERIX_AUTOMATION_MODULES.some(
				(module) => stored[module].unknown || stored[module].text.length > SOVERIX_AUTOMATION_TEXT_MAX_LENGTH,
			),
	);
	const reset = useCallback(() => {
		setError(null);
		setDrafts(null);
	}, []);
	const save = async () => {
		if (!shown || !stored || invalid) return;
		if (SOVERIX_AUTOMATION_MODULES.some((m) => shown[m].enabled && (!shown[m].channelId || !stored[m].text))) {
			setError(automationText('errorIncomplete'));
			return;
		}
		setSaving(true);
		setError(null);
		try {
			const body = (module: SoverixAutomationModule) => ({
				enabled: shown[module].enabled,
				channel_id: shown[module].channelId,
				text: stored[module].text,
			});
			setSettings(await AutomationApi.save(guildId, {welcome: body('welcome'), goodbye: body('goodbye')}));
			setDrafts(null);
			ToastCommands.createToast({type: 'success', children: automationText('saved')});
		} catch (failure) {
			setError(automationErrorText(failure));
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
	return (
		<div className={styles.form} data-flx="soverix-automation.automation-settings-tab.form">
			<div className={styles.muted} data-flx="soverix-automation.automation-settings-tab.description">
				{automationText('tabDescription')}
			</div>
			{editor(
				'welcome',
				shown.welcome.enabled && builtInShown && (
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
				),
			)}
			{editor('goodbye')}
			{error && (
				<div className={styles.error} role="alert" data-flx="soverix-automation.automation-settings-tab.error">
					{error}
				</div>
			)}
			<div className={styles.row} data-flx="soverix-automation.automation-settings-tab.actions">
				<Button
					fitContent
					onClick={() => void save()}
					disabled={!changed || invalid}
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
		</div>
	);
});

export default AutomationSettingsTab;
