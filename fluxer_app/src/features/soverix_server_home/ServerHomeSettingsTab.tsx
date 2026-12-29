// SPDX-License-Identifier: AGPL-3.0-or-later

import {sortRolesByPosition} from '@app/features/app/components/dialogs/shared/PermissionComponents';
import Channels from '@app/features/channel/state/Channels';
import Guilds from '@app/features/guild/state/Guilds';
import automationStyles from '@app/features/soverix_automation/Automation.module.css';
import type {LinkableChannel} from '@app/features/soverix_automation/AutomationText';
import styles from '@app/features/soverix_server_home/ServerHome.module.css';
import {ServerHomeApi, serverHomeErrorText} from '@app/features/soverix_server_home/ServerHomeApi';
import {ServerHomeBlockEditor} from '@app/features/soverix_server_home/ServerHomeBlockEditor';
import {ServerHomeContactEditor} from '@app/features/soverix_server_home/ServerHomeContactEditor';
import {ServerHomeCoverEditor} from '@app/features/soverix_server_home/ServerHomeCoverEditor';
import {
	type HomeBlockDraft,
	type HomeDraft,
	isHomeBlockValid,
	isSameHome,
	toHomeDraft,
	toHomeUpdate,
	toPreviewBlocks,
	toPreviewTeam,
} from '@app/features/soverix_server_home/ServerHomeDraft';
import {serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import {ServerHomePreview} from '@app/features/soverix_server_home/ServerHomePreview';
import ServerHomes from '@app/features/soverix_server_home/ServerHomes';
import {ServerHomeTeamEditor} from '@app/features/soverix_server_home/ServerHomeTeamEditor';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import * as UnsavedChangesCommands from '@app/features/ui/commands/UnsavedChangesCommands';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {Spinner} from '@app/features/ui/components/Spinner';
import Users from '@app/features/user/state/Users';
import {ChannelTypes} from '@fluxer/constants/src/ChannelConstants';
import type {SoverixHomeBlockType} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {moveSoverixHomeBlock} from '@fluxer/constants/src/SoverixServerHomeRules';
import type {
	SoverixHomeSettingsResponse,
	SoverixHomeWarning,
} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useState} from 'react';

const TAB_ID = 'soverix_home';
const EVERYONE = 'everyone';

const ServerHomeSettingsTab: React.FC<{guildId: string}> = observer(({guildId}) => {
	useLingui();
	const guild = Guilds.getGuild(guildId);
	const channels: Array<LinkableChannel> = Channels.getGuildChannels(guildId).flatMap(({id, name, type}) =>
		name && type !== ChannelTypes.GUILD_CATEGORY ? [{id, name}] : [],
	);
	const [settings, storeSettings] = useState<SoverixHomeSettingsResponse | null>(null);
	const setSettings = useCallback((loaded: SoverixHomeSettingsResponse) => {
		Users.cacheUsers(loaded.blocks.flatMap(({team}) => (team ?? []).flatMap(({member}) => member?.user ?? [])));
		storeSettings(loaded);
	}, []);
	const [draft, setDraft] = useState<HomeDraft | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [showProblems, setShowProblems] = useState(false);
	const [saving, setSaving] = useState(false);
	useEffect(() => {
		let active = true;
		ServerHomeApi.settings(guildId).then(
			(loaded) => active && setSettings(loaded),
			(failure) => active && setError(serverHomeErrorText(failure)),
		);
		return () => {
			active = false;
		};
	}, [guildId]);
	const saved = settings && toHomeDraft(settings, channels);
	const shown = draft ?? saved;
	const changed = Boolean(saved && draft && !isSameHome(draft, saved, channels));
	const reset = useCallback(() => {
		setDraft(null);
		setError(null);
		setShowProblems(false);
	}, []);
	const save = async () => {
		if (!shown) return;
		if (!shown.blocks.every((block) => isHomeBlockValid(block, channels))) {
			// The editor of a block is only there when the block is on.
			setDraft({
				...shown,
				blocks: shown.blocks.map((block) => (isHomeBlockValid(block, channels) ? block : {...block, enabled: true})),
			});
			setShowProblems(true);
			setError(serverHomeText('errorIncomplete'));
			return;
		}
		setSaving(true);
		setError(null);
		try {
			setSettings(await ServerHomeApi.save(guildId, toHomeUpdate(shown, channels)));
			setDraft(null);
			setShowProblems(false);
			void ServerHomes.ensureHome(guildId, 0);
			ToastCommands.createToast({type: 'success', children: serverHomeText('saved')});
		} catch (failure) {
			setError(serverHomeErrorText(failure));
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
				data-flx="soverix-server-home.server-home-settings-tab.load-error"
			>
				{error}
			</div>
		) : (
			<Spinner data-flx="soverix-server-home.server-home-settings-tab.spinner" />
		);
	}
	const change = (patch: Partial<HomeDraft>) => setDraft((current) => ({...(current ?? shown), ...patch}));
	const changeBlock = (type: SoverixHomeBlockType, patch: Partial<HomeBlockDraft>) =>
		setDraft((current) => {
			const base = current ?? shown;
			return {...base, blocks: base.blocks.map((block) => (block.type === type ? {...block, ...patch} : block))};
		});
	const roleOptions = [
		{value: EVERYONE, label: serverHomeText('everyone')},
		...sortRolesByPosition(Object.values(guild.roles).filter((role) => !role.isEveryone && !role.managed)).map(
			({id, name}) => ({value: id, label: name}),
		),
	];
	// The chosen one stays visible when it was deleted.
	if (shown.baseRoleId !== null && !roleOptions.some(({value}) => value === shown.baseRoleId)) {
		roleOptions.push({
			value: shown.baseRoleId,
			label: guild.roles[shown.baseRoleId]?.name ?? serverHomeText('unknownRole'),
		});
	}
	const rankingOffered = !settings.warnings.some(({code}) => code === 'levels_off');
	// The warnings are about the saved settings.
	const baseWarning =
		shown.baseRoleId === settings.base_role_id
			? settings.warnings.find(
					(warning): warning is Extract<SoverixHomeWarning, {suggested_role_id: unknown}> =>
						'suggested_role_id' in warning,
				)
			: undefined;
	const suggestedId = baseWarning?.suggested_role_id ?? null;
	const suggestedName =
		suggestedId === guildId ? serverHomeText('everyone') : (guild.roles[suggestedId ?? '']?.name ?? null);
	const warningsOf = (type: SoverixHomeBlockType): Array<string> =>
		settings.warnings.flatMap((warning) => {
			switch (warning.code) {
				case 'levels_off':
					return type === 'ranking' ? [serverHomeText('warn_levels_off')] : [];
				case 'link_missing':
					return type === 'links' ? [serverHomeText('warn_link_missing')] : [];
				case 'link_hidden': {
					const name = channels.find(({id}) => id === warning.channel_id)?.name;
					return type === 'links' ? [`${serverHomeText('warn_link_hidden')} #${name ?? warning.channel_id}`] : [];
				}
				case 'content_blocked':
					return type === warning.type ? [serverHomeText('warn_content_blocked')] : [];
				default:
					return [];
			}
		});
	return (
		<div className={automationStyles.form} data-flx="soverix-server-home.server-home-settings-tab.form">
			<div className={automationStyles.section} data-flx="soverix-server-home.server-home-settings-tab.general">
				<div className={automationStyles.muted} data-flx="soverix-server-home.server-home-settings-tab.description">
					{serverHomeText('tabDescription')}
				</div>
				<Switch
					label={serverHomeText('enable')}
					description={serverHomeText('enableHint')}
					value={shown.enabled}
					onChange={(enabled) => change({enabled})}
					disabled={saving}
					data-flx="soverix-server-home.server-home-settings-tab.enable"
				/>
				<Switch
					label={serverHomeText('openOnJoin')}
					description={serverHomeText('openOnJoinHint')}
					value={shown.openOnJoin}
					onChange={(openOnJoin) => change({openOnJoin})}
					disabled={saving}
					data-flx="soverix-server-home.server-home-settings-tab.open-on-join"
				/>
				<Combobox<string>
					label={serverHomeText('baseRole')}
					description={serverHomeText('baseRoleHint')}
					value={shown.baseRoleId ?? EVERYONE}
					options={roleOptions}
					onChange={(id) => change({baseRoleId: id === EVERYONE ? null : id})}
					disabled={saving}
					data-flx="soverix-server-home.server-home-settings-tab.base-role"
				/>
				{baseWarning && (
					<div
						className={automationStyles.notice}
						role="status"
						data-flx="soverix-server-home.server-home-settings-tab.base-role-warning"
					>
						{serverHomeText(`warn_${baseWarning.code}`)}
						{suggestedName !== null && (
							<Button
								variant="secondary"
								small
								fitContent
								onClick={() => change({baseRoleId: suggestedId === guildId ? null : suggestedId})}
								disabled={saving}
								data-flx="soverix-server-home.server-home-settings-tab.use-suggested-role"
							>
								{serverHomeText('useSuggested', {role: suggestedName})}
							</Button>
						)}
					</div>
				)}
			</div>
			<div className={automationStyles.section} data-flx="soverix-server-home.server-home-settings-tab.blocks">
				<h2 className={automationStyles.title} data-flx="soverix-server-home.server-home-settings-tab.blocks-title">
					{serverHomeText('blocksTitle')}
				</h2>
				<ol className={styles.plainList} data-flx="soverix-server-home.server-home-settings-tab.blocks-list">
					{shown.blocks.map((block, index) => (
						<ServerHomeBlockEditor
							key={block.type}
							block={block}
							channels={channels}
							warnings={warningsOf(block.type)}
							isFirst={index === 0}
							isLast={index === shown.blocks.length - 1}
							showProblems={showProblems}
							disabled={saving}
							onChange={(patch) => changeBlock(block.type, patch)}
							onMove={(step) => change({blocks: moveSoverixHomeBlock(shown.blocks, block.type, step)})}
							data-flx="soverix-server-home.server-home-settings-tab.block"
						>
							{block.type === 'contact' && (
								<ServerHomeContactEditor
									block={block}
									showProblems={showProblems}
									disabled={saving}
									onChange={(patch) => changeBlock(block.type, patch)}
									data-flx="soverix-server-home.server-home-settings-tab.contact"
								/>
							)}
							{block.type === 'team' && (
								<ServerHomeTeamEditor
									guildId={guildId}
									team={block.team}
									showProblems={showProblems}
									disabled={saving}
									onChange={(team) => changeBlock(block.type, {team})}
									data-flx="soverix-server-home.server-home-settings-tab.team"
								/>
							)}
							{block.type === 'hero' && (
								<ServerHomeCoverEditor
									guildId={guildId}
									hasCover={Boolean(settings.cover)}
									disabled={saving}
									onChanged={(next) => {
										setSettings(next);
										void ServerHomes.ensureHome(guildId, 0);
									}}
									data-flx="soverix-server-home.server-home-settings-tab.cover"
								/>
							)}
						</ServerHomeBlockEditor>
					))}
				</ol>
			</div>
			<div className={automationStyles.section} data-flx="soverix-server-home.server-home-settings-tab.preview-section">
				<ServerHomePreview
					guild={guild}
					blocks={toPreviewBlocks(shown, channels, rankingOffered)}
					cover={settings.cover}
					team={toPreviewTeam(shown)}
					data-flx="soverix-server-home.server-home-settings-tab.preview"
				/>
			</div>
			{error && (
				<div
					className={automationStyles.error}
					role="alert"
					data-flx="soverix-server-home.server-home-settings-tab.error"
				>
					{error}
				</div>
			)}
			<div className={automationStyles.row} data-flx="soverix-server-home.server-home-settings-tab.actions">
				<Button
					fitContent
					onClick={() => void save()}
					disabled={!changed}
					submitting={saving}
					data-flx="soverix-server-home.server-home-settings-tab.save"
				>
					{serverHomeText('save')}
				</Button>
				{changed && (
					<Button
						variant="secondary"
						fitContent
						onClick={reset}
						disabled={saving}
						data-flx="soverix-server-home.server-home-settings-tab.reset"
					>
						{serverHomeText('reset')}
					</Button>
				)}
			</div>
		</div>
	);
});

export default ServerHomeSettingsTab;
