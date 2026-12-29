// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_server_home/ServerHome.module.css';
import {
	type HomeBlockDraft,
	type HomeProfileDraft,
	newHomeProfile,
} from '@app/features/soverix_server_home/ServerHomeDraft';
import {serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import {Button} from '@app/features/ui/button/Button';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Input} from '@app/features/ui/components/form/FormInput';
import {
	SOVERIX_HOME_EMAIL_MAX_LENGTH,
	SOVERIX_HOME_LINK_URL_MAX_LENGTH,
	SOVERIX_HOME_MAX_PROFILES,
	SOVERIX_HOME_SITE_DOMAINS,
	SOVERIX_HOME_SITES,
	type SoverixHomeSite,
} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {findSoverixHomeProfileProblem, isSoverixHomeEmail} from '@fluxer/constants/src/SoverixServerHomeRules';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

function profileError({site, url}: HomeProfileDraft, showProblems: boolean): string | undefined {
	// Not while the address is still being written for the first time.
	if (!showProblems && url.trim().length <= 'https://'.length) return undefined;
	const problem = findSoverixHomeProfileProblem(site, url);
	if (problem === null) return undefined;
	return serverHomeText(problem === 'site' ? 'profileProblem_site' : 'linkProblem_url');
}

interface ServerHomeContactEditorProps {
	block: HomeBlockDraft;
	showProblems: boolean;
	disabled: boolean;
	onChange: (patch: Partial<HomeBlockDraft>) => void;
}

export const ServerHomeContactEditor: React.FC<ServerHomeContactEditorProps> = observer(
	({block: {email, profiles}, showProblems, disabled, onChange}) => {
		useLingui();
		const change = (key: string, patch: Partial<HomeProfileDraft>) =>
			onChange({profiles: profiles.map((profile) => (profile.key === key ? {...profile, ...patch} : profile))});
		const wrongEmail = email.trim() !== '' && !isSoverixHomeEmail(email.trim());
		return (
			<>
				<Input
					type="email"
					label={serverHomeText('contactEmailField')}
					value={email}
					maxLength={SOVERIX_HOME_EMAIL_MAX_LENGTH}
					autoComplete="off"
					onChange={(event) => onChange({email: event.target.value})}
					error={showProblems && wrongEmail ? serverHomeText('contactEmailProblem') : undefined}
					footer={
						<div className={styles.muted} data-flx="soverix-server-home.server-home-contact-editor.email-hint">
							{serverHomeText('contactEmailHint')}
						</div>
					}
					disabled={disabled}
					data-flx="soverix-server-home.server-home-contact-editor.email"
				/>
				{profiles.length > 0 && (
					<ul className={styles.plainList} data-flx="soverix-server-home.server-home-contact-editor.profiles">
						{profiles.map((profile) => (
							<li
								key={profile.key}
								className={styles.teamRow}
								data-flx="soverix-server-home.server-home-contact-editor.profile"
							>
								<div className={styles.profileSite} data-flx="soverix-server-home.server-home-contact-editor.site-cell">
									<Combobox<SoverixHomeSite>
										aria-label={serverHomeText('profileSite')}
										value={profile.site}
										options={SOVERIX_HOME_SITES.map((site) => ({value: site, label: serverHomeText(`site_${site}`)}))}
										onChange={(site) => change(profile.key, {site})}
										disabled={disabled}
										data-flx="soverix-server-home.server-home-contact-editor.site"
									/>
								</div>
								<div className={styles.teamRowTitle} data-flx="soverix-server-home.server-home-contact-editor.url-cell">
									<Input
										aria-label={`${serverHomeText('linkUrl')}: ${serverHomeText(`site_${profile.site}`)}`}
										value={profile.url}
										maxLength={SOVERIX_HOME_LINK_URL_MAX_LENGTH}
										placeholder={`https://${SOVERIX_HOME_SITE_DOMAINS[profile.site]?.[0] ?? ''}`}
										onChange={(event) => change(profile.key, {url: event.target.value})}
										error={profileError(profile, showProblems)}
										disabled={disabled}
										data-flx="soverix-server-home.server-home-contact-editor.url"
									/>
								</div>
								<Button
									variant="secondary"
									small
									fitContent
									aria-label={`${serverHomeText('profileRemove')}: ${serverHomeText(`site_${profile.site}`)}`}
									onClick={() => onChange({profiles: profiles.filter(({key}) => key !== profile.key)})}
									disabled={disabled}
									data-flx="soverix-server-home.server-home-contact-editor.remove"
								>
									{serverHomeText('profileRemove')}
								</Button>
							</li>
						))}
					</ul>
				)}
				<Button
					variant="secondary"
					small
					fitContent
					onClick={() => onChange({profiles: [...profiles, newHomeProfile()]})}
					disabled={disabled || profiles.length >= SOVERIX_HOME_MAX_PROFILES}
					data-flx="soverix-server-home.server-home-contact-editor.add"
				>
					{serverHomeText('profileAdd')}
				</Button>
			</>
		);
	},
);
