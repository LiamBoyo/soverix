// SPDX-License-Identifier: AGPL-3.0-or-later

import {isTrustedExternalUrl, openExternalUrlWithWarning} from '@app/features/messaging/utils/ExternalLinkUtils';
import styles from '@app/features/soverix_server_home/ServerHome.module.css';
import {serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Button} from '@app/features/ui/button/Button';
import * as TextCopyCommands from '@app/features/ui/commands/TextCopyCommands';
import {BlueskyIcon} from '@app/features/ui/components/icons/BlueskyIcon';
import type {SoverixHomeSite} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {soverixHomeProfileTarget} from '@fluxer/constants/src/SoverixServerHomeRules';
import type {SoverixHomeProfile} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';
import {useLingui} from '@lingui/react';
import {
	CopyIcon,
	DiscordLogoIcon,
	EnvelopeSimpleIcon,
	FacebookLogoIcon,
	GithubLogoIcon,
	GlobeIcon,
	type Icon,
	InstagramLogoIcon,
	MastodonLogoIcon,
	PawPrintIcon,
	TelegramLogoIcon,
	TiktokLogoIcon,
	TwitchLogoIcon,
	TwitterLogoIcon,
	YoutubeLogoIcon,
} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

const ICON_SIZE = 22;
const ICONS: Readonly<Record<Exclude<SoverixHomeSite, 'bluesky'>, Icon>> = {
	website: GlobeIcon,
	twitter: TwitterLogoIcon,
	mastodon: MastodonLogoIcon,
	telegram: TelegramLogoIcon,
	instagram: InstagramLogoIcon,
	facebook: FacebookLogoIcon,
	tiktok: TiktokLogoIcon,
	youtube: YoutubeLogoIcon,
	twitch: TwitchLogoIcon,
	github: GithubLogoIcon,
	discord: DiscordLogoIcon,
	furaffinity: PawPrintIcon,
};

const SiteIcon: React.FC<{site: SoverixHomeSite}> = ({site}) => {
	if (site === 'bluesky') {
		return (
			<BlueskyIcon size={ICON_SIZE} className={styles.blueskyIcon} data-flx="soverix-server-home.site-icon.bluesky" />
		);
	}
	const SiteLogo = ICONS[site];
	return <SiteLogo size={remFromPx(ICON_SIZE)} weight="fill" data-flx="soverix-server-home.site-icon.logo" />;
};

const ProfileLink: React.FC<{profile: SoverixHomeProfile}> = observer(({profile: {site, url}}) => (
	<a
		className={styles.profile}
		href={url}
		target="_blank"
		rel="noopener noreferrer"
		onClick={(event) => {
			if (isTrustedExternalUrl(url)) return;
			event.preventDefault();
			openExternalUrlWithWarning(url);
		}}
		data-flx="soverix-server-home.profile-link.open-website"
	>
		<span className={styles.profileIcon} aria-hidden="true" data-flx="soverix-server-home.profile-link.icon">
			<SiteIcon site={site} data-flx="soverix-server-home.profile-link.site-icon" />
		</span>
		<span className={styles.newcomerText} data-flx="soverix-server-home.profile-link.text">
			<span className={styles.linkLabel} data-flx="soverix-server-home.profile-link.site">
				{serverHomeText(`site_${site}`)}
			</span>
			<span className={styles.profileTarget} data-flx="soverix-server-home.profile-link.target">
				{soverixHomeProfileTarget(url)}
			</span>
		</span>
	</a>
));

interface ServerHomeContactProps {
	email: string | null;
	profiles: ReadonlyArray<SoverixHomeProfile>;
}

export const ServerHomeContact: React.FC<ServerHomeContactProps> = observer(({email, profiles}) => {
	const {i18n} = useLingui();
	return (
		<>
			{email && (
				<div className={styles.email} data-flx="soverix-server-home.server-home-contact.email">
					<span
						className={styles.profileIcon}
						aria-hidden="true"
						data-flx="soverix-server-home.server-home-contact.icon"
					>
						<EnvelopeSimpleIcon
							size={remFromPx(ICON_SIZE)}
							weight="fill"
							data-flx="soverix-server-home.server-home-contact.envelope"
						/>
					</span>
					<span className={styles.emailText} data-flx="soverix-server-home.server-home-contact.text">
						<span className={styles.muted} data-flx="soverix-server-home.server-home-contact.label">
							{serverHomeText('contactEmail')}
						</span>
						<span className={styles.emailAddress} data-flx="soverix-server-home.server-home-contact.address">
							{email}
						</span>
					</span>
					<Button
						variant="secondary"
						small
						fitContent
						leftIcon={<CopyIcon size={remFromPx(16)} data-flx="soverix-server-home.server-home-contact.copy-icon" />}
						aria-label={`${serverHomeText('contactCopy')}: ${email}`}
						onClick={() => void TextCopyCommands.copy(i18n, email)}
						data-flx="soverix-server-home.server-home-contact.copy"
					>
						{serverHomeText('contactCopy')}
					</Button>
				</div>
			)}
			{profiles.length > 0 && (
				<ul className={styles.links} data-flx="soverix-server-home.server-home-contact.profiles">
					{profiles.map((profile, index) => (
						<li key={index} className={styles.linkItem} data-flx="soverix-server-home.server-home-contact.item">
							<ProfileLink profile={profile} data-flx="soverix-server-home.server-home-contact.profile" />
						</li>
					))}
				</ul>
			)}
		</>
	);
});
