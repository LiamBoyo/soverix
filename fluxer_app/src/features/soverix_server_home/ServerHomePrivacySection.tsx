// SPDX-License-Identifier: AGPL-3.0-or-later

import {SettingsSection} from '@app/features/app/components/dialogs/shared/SettingsSection';
import {Logger} from '@app/features/platform/utils/AppLogger';
import automationStyles from '@app/features/soverix_automation/Automation.module.css';
import styles from '@app/features/soverix_server_home/ServerHome.module.css';
import {ServerHomeApi, serverHomeErrorText} from '@app/features/soverix_server_home/ServerHomeApi';
import {serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import ServerHomes from '@app/features/soverix_server_home/ServerHomes';
import {Button} from '@app/features/ui/button/Button';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import type {SoverixHomePrivacyResponse} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useState} from 'react';

const logger = new Logger('ServerHomePrivacySection');

/** My Profile: whether home pages may name the user. Hidden while the instance has no home pages. */
export const ServerHomePrivacySection: React.FC = observer(() => {
	useLingui();
	const {enabled} = ServerHomes;
	const [privacy, setPrivacy] = useState<SoverixHomePrivacyResponse | null>(null);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		void ServerHomes.ensureConfig();
		if (!enabled) return;
		let active = true;
		ServerHomeApi.privacy().then(
			(loaded) => active && setPrivacy(loaded),
			(failure) => {
				logger.warn('Could not load the home page settings of the user', failure);
				if (active) setError(serverHomeErrorText(failure));
			},
		);
		return () => {
			active = false;
		};
	}, [enabled]);
	if (!enabled) return null;
	const change = async (request: () => Promise<SoverixHomePrivacyResponse>) => {
		setSaving(true);
		setError(null);
		try {
			setPrivacy(await request());
		} catch (failure) {
			setError(serverHomeErrorText(failure));
		} finally {
			setSaving(false);
		}
	};
	return (
		<SettingsSection
			id="soverix-server-home"
			title={serverHomeText('privacyTitle')}
			description={serverHomeText('privacyDescription')}
			data-flx="soverix-server-home.server-home-privacy-section.section"
		>
			<div className={styles.privacy} data-flx="soverix-server-home.server-home-privacy-section.content">
				{privacy && (
					<Switch
						label={serverHomeText('privacyShown')}
						description={serverHomeText('privacyShownHint')}
						value={privacy.shown}
						onChange={(shown) => void change(() => ServerHomeApi.setShown(shown))}
						disabled={saving}
						data-flx="soverix-server-home.server-home-privacy-section.shown"
					/>
				)}
				{privacy && privacy.left_teams.length > 0 && (
					<div data-flx="soverix-server-home.server-home-privacy-section.left-teams">
						<h3
							className={styles.sectionTitlePlain}
							data-flx="soverix-server-home.server-home-privacy-section.left-title"
						>
							{serverHomeText('leftTeams')}
						</h3>
						<p className={styles.muted} data-flx="soverix-server-home.server-home-privacy-section.left-hint">
							{serverHomeText('leftTeamsHint')}
						</p>
						<ul className={styles.leftTeams} data-flx="soverix-server-home.server-home-privacy-section.left-list">
							{privacy.left_teams.map(({guild_id: guildId, name}) => (
								<li
									key={guildId}
									className={styles.leftTeam}
									data-flx="soverix-server-home.server-home-privacy-section.left-team"
								>
									<span
										className={styles.teamRowName}
										dir="auto"
										data-flx="soverix-server-home.server-home-privacy-section.left-name"
									>
										{name}
									</span>
									<Button
										variant="secondary"
										small
										fitContent
										aria-label={`${serverHomeText('leftTeamsAllow')}: ${name}`}
										onClick={() => void change(() => ServerHomeApi.allowTeam(guildId))}
										disabled={saving}
										data-flx="soverix-server-home.server-home-privacy-section.allow"
									>
										{serverHomeText('leftTeamsAllow')}
									</Button>
								</li>
							))}
						</ul>
					</div>
				)}
				{error && (
					<div
						className={automationStyles.error}
						role="alert"
						data-flx="soverix-server-home.server-home-privacy-section.error"
					>
						{error}
					</div>
				)}
			</div>
		</SettingsSection>
	);
});
