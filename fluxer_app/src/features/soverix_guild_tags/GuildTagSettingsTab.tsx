// SPDX-License-Identifier: AGPL-3.0-or-later

import {GuildTagApi, guildTagErrorText} from '@app/features/soverix_guild_tags/GuildTagApi';
import {GuildTagBadgePicker} from '@app/features/soverix_guild_tags/GuildTagBadgePicker';
import {guildTagText} from '@app/features/soverix_guild_tags/GuildTagMessages';
import {GuildTagPreview} from '@app/features/soverix_guild_tags/GuildTagPreview';
import styles from '@app/features/soverix_guild_tags/GuildTags.module.css';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {ColorPickerField} from '@app/features/ui/components/form/ColorPickerField';
import {Input} from '@app/features/ui/components/form/FormInput';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {Spinner} from '@app/features/ui/components/Spinner';
import {
	isSoverixGuildTagBadge,
	isSoverixPixelBadge,
	SOVERIX_GUILD_TAG_DEFAULT_COLOR,
	SOVERIX_GUILD_TAG_MAX_LENGTH,
	SOVERIX_GUILD_TAG_PATTERN,
	type SoverixGuildTagBadge,
} from '@fluxer/constants/src/SoverixGuildTagConstants';
import type {SoverixGuildTagSettingsResponse} from '@fluxer/schema/src/domains/user/SoverixGuildTagSchemas';
import {i18n} from '@lingui/core';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useState} from 'react';

interface Draft {
	enabled: boolean;
	tag: string;
	badge: SoverixGuildTagBadge;
	color: number;
}

const toDraft = (settings: SoverixGuildTagSettingsResponse): Draft => ({
	enabled: settings.enabled,
	tag: settings.tag ?? '',
	badge: isSoverixGuildTagBadge(settings.badge) ? settings.badge : 'star',
	color: settings.color ?? SOVERIX_GUILD_TAG_DEFAULT_COLOR,
});

const GuildTagSettingsTab: React.FC<{guildId: string}> = observer(({guildId}) => {
	useLingui();
	const [settings, setSettings] = useState<SoverixGuildTagSettingsResponse | null>(null);
	const [draft, setDraft] = useState<Draft | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const apply = useCallback((next: SoverixGuildTagSettingsResponse) => {
		setSettings(next);
		setDraft(toDraft(next));
	}, []);
	useEffect(() => {
		let active = true;
		GuildTagApi.settings(guildId).then(
			(loaded) => active && apply(loaded),
			(failure) => active && setError(guildTagErrorText(failure)),
		);
		return () => {
			active = false;
		};
	}, [guildId, apply]);
	if (!settings || !draft) {
		return error ? (
			<div className={styles.error} role="alert" data-flx="soverix-guild-tags.guild-tag-settings-tab.load-error">
				{error}
			</div>
		) : (
			<Spinner data-flx="soverix-guild-tags.guild-tag-settings-tab.spinner" />
		);
	}
	const locked = saving || settings.staff_disabled;
	// The cooldown only blocks saving, so every look can be tried in the preview.
	const coolingDown = settings.next_change_at !== null && Date.parse(settings.next_change_at) > Date.now();
	const saved = toDraft(settings);
	const changed =
		draft.enabled !== saved.enabled ||
		draft.tag !== saved.tag ||
		draft.badge !== saved.badge ||
		draft.color !== saved.color;
	const change = (patch: Partial<Draft>) => setDraft({...draft, ...patch});
	const save = async () => {
		if (!SOVERIX_GUILD_TAG_PATTERN.test(draft.tag)) {
			setError(guildTagText('errorInvalid'));
			return;
		}
		setSaving(true);
		setError(null);
		try {
			apply(await GuildTagApi.save(guildId, draft));
			ToastCommands.createToast({type: 'success', children: guildTagText('saved')});
		} catch (failure) {
			setError(guildTagErrorText(failure));
		} finally {
			setSaving(false);
		}
	};
	return (
		<div className={styles.form} data-flx="soverix-guild-tags.guild-tag-settings-tab.form">
			<div className={styles.muted} data-flx="soverix-guild-tags.guild-tag-settings-tab.description">
				{guildTagText('tabDescription')}
			</div>
			{settings.staff_disabled && (
				<div
					className={styles.notice}
					role="status"
					data-flx="soverix-guild-tags.guild-tag-settings-tab.staff-disabled"
				>
					{guildTagText('staffDisabled')}
				</div>
			)}
			<Switch
				label={guildTagText('enable')}
				value={draft.enabled}
				onChange={(enabled) => change({enabled})}
				disabled={locked || coolingDown}
				data-flx="soverix-guild-tags.guild-tag-settings-tab.enable"
			/>
			{draft.enabled && (
				<div className={styles.notice} data-flx="soverix-guild-tags.guild-tag-settings-tab.public-warning">
					{guildTagText('publicWarning')}
				</div>
			)}
			<div data-flx="soverix-guild-tags.guild-tag-settings-tab.tag-field">
				<Input
					label={guildTagText('tagField')}
					value={draft.tag}
					maxLength={SOVERIX_GUILD_TAG_MAX_LENGTH}
					autoComplete="off"
					disabled={locked}
					onChange={(event) => change({tag: event.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase()})}
					data-flx="soverix-guild-tags.guild-tag-settings-tab.tag-input"
				/>
				<div className={styles.muted} data-flx="soverix-guild-tags.guild-tag-settings-tab.tag-hint">
					{guildTagText('tagHint')}
				</div>
			</div>
			<GuildTagPreview
				guildId={guildId}
				tag={draft.tag}
				badge={draft.badge}
				color={draft.color}
				data-flx="soverix-guild-tags.guild-tag-settings-tab.preview"
			/>
			<GuildTagBadgePicker
				badge={draft.badge}
				color={draft.color}
				disabled={locked}
				onChange={(badge) => change({badge})}
				data-flx="soverix-guild-tags.guild-tag-settings-tab.badge-picker"
			/>
			<ColorPickerField
				label={guildTagText(isSoverixPixelBadge(draft.badge) ? 'cardColorField' : 'colorField')}
				value={draft.color}
				onChange={(color) => change({color})}
				disabled={locked}
				data-flx="soverix-guild-tags.guild-tag-settings-tab.color"
			/>
			<div className={styles.muted} data-flx="soverix-guild-tags.guild-tag-settings-tab.cooldown">
				{settings.next_change_at && coolingDown
					? `${guildTagText('cooldownUntil')} ${new Date(settings.next_change_at).toLocaleString(i18n.locale)}`
					: guildTagText('cooldownNote')}
			</div>
			{error && (
				<div className={styles.error} role="alert" data-flx="soverix-guild-tags.guild-tag-settings-tab.error">
					{error}
				</div>
			)}
			<div className={styles.row} data-flx="soverix-guild-tags.guild-tag-settings-tab.actions">
				<Button
					onClick={() => void save()}
					disabled={locked || coolingDown}
					submitting={saving}
					data-flx="soverix-guild-tags.guild-tag-settings-tab.save"
				>
					{guildTagText('save')}
				</Button>
				{settings.configured && changed && (
					<Button
						variant="secondary"
						onClick={() => {
							setError(null);
							setDraft(saved);
						}}
						disabled={saving}
						data-flx="soverix-guild-tags.guild-tag-settings-tab.reset"
					>
						{guildTagText('previewReset')}
					</Button>
				)}
			</div>
		</div>
	);
});

export default GuildTagSettingsTab;
