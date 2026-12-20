// SPDX-License-Identifier: AGPL-3.0-or-later

import {Routes} from '@app/app/Routes';
import {SettingsSection} from '@app/features/app/components/dialogs/shared/SettingsSection';
import * as RouterUtils from '@app/features/navigation/utils/RouterUtils';
import SessionManager from '@app/features/platform/state/AuthSession';
import {Logger} from '@app/features/platform/utils/AppLogger';
import LevelAccess from '@app/features/soverix_levels/LevelAccess';
import {LevelApi, levelErrorText} from '@app/features/soverix_levels/LevelApi';
import {levelText, rankLabel, xpLabel} from '@app/features/soverix_levels/LevelMessages';
import {LevelProgress} from '@app/features/soverix_levels/LevelProgress';
import styles from '@app/features/soverix_levels/Levels.module.css';
import {ProfileLevels} from '@app/features/soverix_levels/ProfileLevels';
import {RankCards} from '@app/features/soverix_levels/RankCard';
import {Button} from '@app/features/ui/button/Button';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import type {SoverixLevelSettings, SoverixOwnLevelResponse} from '@fluxer/schema/src/domains/user/SoverixLevelSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import {useEffect, useState} from 'react';

const logger = new Logger('LevelSettingsSection');

/** My Profile: the own level and the three privacy switches. Hidden while LevelUP is not live. */
export const LevelSettingsSection = observer(() => {
	useLingui();
	const enabled = LevelAccess.enabled;
	const [own, setOwn] = useState<SoverixOwnLevelResponse | null>(null);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		LevelAccess.ensure();
		if (!enabled) return;
		let cancelled = false;
		LevelApi.own()
			.then((response) => {
				if (!cancelled) setOwn(response);
			})
			.catch((failure) => {
				logger.warn('Could not load the own level', failure);
				if (!cancelled) setError(levelErrorText(failure));
			});
		return () => {
			cancelled = true;
		};
	}, [enabled]);
	if (!enabled) return null;
	const change = async (key: keyof SoverixLevelSettings, value: boolean) => {
		setSaving(true);
		setError(null);
		try {
			setOwn(await LevelApi.updateSettings({[key]: value}));
			const userId = SessionManager.userId;
			if (userId) {
				ProfileLevels.forget(userId);
				RankCards.forget(userId);
			}
		} catch (failure) {
			setError(levelErrorText(failure));
		} finally {
			setSaving(false);
		}
	};
	const switches: Array<{key: keyof SoverixLevelSettings; label: string; hint: string}> = [
		{key: 'show_on_profile', label: levelText('showOnProfile'), hint: levelText('showOnProfileHint')},
		{key: 'show_on_leaderboard', label: levelText('showOnLeaderboard'), hint: levelText('showOnLeaderboardHint')},
		{key: 'levelup_notify', label: levelText('levelupNotify'), hint: levelText('levelupNotifyHint')},
	];
	return (
		<SettingsSection
			id="soverix-level"
			title={levelText('settingsTitle')}
			description={levelText('settingsDescription')}
			data-flx="soverix-levels.level-settings-section.section"
		>
			<div className={styles.settings} data-flx="soverix-levels.level-settings-section.settings">
				{own && (
					<div className={styles.settingsSummary} data-flx="soverix-levels.level-settings-section.summary">
						<LevelProgress progress={own} data-flx="soverix-levels.level-settings-section.level-progress" />
						<div className={styles.settingsMeta} data-flx="soverix-levels.level-settings-section.meta">
							<span data-flx="soverix-levels.level-settings-section.total">
								{levelText('totalXp')}: {xpLabel(own.total_xp)}
							</span>
							{own.rank !== null && (
								<span data-flx="soverix-levels.level-settings-section.rank">
									{levelText('rank')}: {rankLabel(own.rank)}
								</span>
							)}
							{own.rank === null && own.would_be_rank !== null && (
								<span data-flx="soverix-levels.level-settings-section.would-be-rank">
									{levelText('wouldBeRank')} {rankLabel(own.would_be_rank)}
								</span>
							)}
						</div>
						{own.excluded && (
							<div className={styles.notice} data-flx="soverix-levels.level-settings-section.excluded">
								{levelText('excluded')}
							</div>
						)}
						<div data-flx="soverix-levels.level-settings-section.leaderboard-link">
							<Button
								small
								variant="secondary"
								onClick={() => RouterUtils.transitionTo(Routes.LEVELS)}
								data-flx="soverix-levels.level-settings-section.button.open-leaderboard"
							>
								{levelText('openLeaderboard')}
							</Button>
						</div>
					</div>
				)}
				{own &&
					switches.map(({key, label, hint}) => (
						<Switch
							key={key}
							label={label}
							description={hint}
							value={own.settings[key]}
							onChange={(value) => void change(key, value)}
							disabled={saving}
							data-flx={`soverix-levels.level-settings-section.switch--${key}`}
						/>
					))}
				{error && (
					<div className={styles.error} role="alert" data-flx="soverix-levels.level-settings-section.error">
						{error}
					</div>
				)}
			</div>
		</SettingsSection>
	);
});
