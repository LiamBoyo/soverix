// SPDX-License-Identifier: AGPL-3.0-or-later

import Accessibility from '@app/features/accessibility/state/Accessibility';
import {useShouldAnimate} from '@app/features/app/hooks/useShouldAnimate';
import Channels from '@app/features/channel/state/Channels';
import {GuildIcon} from '@app/features/guild/components/popouts/GuildIcon';
import type {Guild} from '@app/features/guild/models/Guild';
import GuildCount from '@app/features/guild/state/GuildCount';
import {formatNumber} from '@app/features/i18n/utils/IntlCache';
import {SafeMarkdown} from '@app/features/messaging/components/markdown';
import {MarkdownContext} from '@app/features/messaging/components/markdown/renderers/RendererTypes';
import {isTrustedExternalUrl, openExternalUrlWithWarning} from '@app/features/messaging/utils/ExternalLinkUtils';
import * as NavigationCommands from '@app/features/navigation/commands/NavigationCommands';
import styles from '@app/features/soverix_server_home/ServerHome.module.css';
import {ServerHomeContact} from '@app/features/soverix_server_home/ServerHomeContact';
import {type ServerHomeTextKey, serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import {
	type HomeNewPerson,
	type HomeRankedPerson,
	type HomeTeamPerson,
	ServerHomeNewcomers,
	ServerHomeOwnRank,
	ServerHomeRanking,
	ServerHomeTeam,
	toHomePerson,
} from '@app/features/soverix_server_home/ServerHomePeople';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import markupStyles from '@app/features/theme/styles/Markup.module.css';
import {ArrowRightIcon} from '@app/features/ui/icons/DirectionalIcons';
import * as AvatarUtils from '@app/features/user/utils/AvatarUtils';
import {getFormattingLocale} from '@app/features/user/utils/LocaleUtils';
import {
	SOVERIX_HOME_COVER_ASPECT,
	SOVERIX_HOME_COVER_PHONE_ASPECT,
	type SoverixHomeBlockType,
} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {soverixHomeLinkHost} from '@fluxer/constants/src/SoverixServerHomeRules';
import type {
	SoverixHomeBlock,
	SoverixHomeCover,
	SoverixHomeLink,
	SoverixHomeOwnRank,
	SoverixHomeProfile,
} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';
import {useLingui} from '@lingui/react';
import {ArrowSquareOutIcon, HashIcon} from '@phosphor-icons/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useId} from 'react';

export type HomeRanking =
	| {state: 'loading' | 'locked' | 'gathering'}
	| {state: 'error'; text: string}
	/** `own` undefined: leave the line out. */
	| {state: 'ready'; people: ReadonlyArray<HomeRankedPerson>; own?: SoverixHomeOwnRank | null; ownOff?: boolean};

export type HomeNewcomers =
	| {state: 'loading' | 'locked'}
	| {state: 'error'; text: string}
	| {state: 'ready'; people: ReadonlyArray<HomeNewPerson>};

interface ServerHomeViewProps {
	guild: Guild;
	blocks: ReadonlyArray<SoverixHomeBlock>;
	/** The image only for this page. Without it the banner of the community is shown. */
	cover: SoverixHomeCover | null | undefined;
	ranking: HomeRanking;
	newcomers: HomeNewcomers;
	/** Instead of the team of the block, for the preview. */
	team?: ReadonlyArray<HomeTeamPerson>;
	/** The same for the contact block, while it is empty. */
	contact?: {email: string; profiles: ReadonlyArray<SoverixHomeProfile>};
	/** The blocks that show made-up content, only in the preview. */
	samples?: ReadonlyArray<SoverixHomeBlockType>;
	/** Called before the page leads to a channel. */
	onLeave?: () => void;
}

interface SectionProps {
	title: ServerHomeTextKey;
	note?: ServerHomeTextKey;
	sample?: boolean;
	children: React.ReactNode;
}

const Section: React.FC<SectionProps> = observer(({title, note, sample, children}) => {
	const titleId = useId();
	return (
		<section className={styles.section} aria-labelledby={titleId} data-flx="soverix-server-home.section.section">
			<div data-flx="soverix-server-home.section.header">
				<h2 id={titleId} className={styles.sectionTitle} data-flx="soverix-server-home.section.title">
					{serverHomeText(title)}
					{sample && (
						<span className={styles.sampleTag} data-flx="soverix-server-home.section.sample">
							{serverHomeText('sample')}
						</span>
					)}
				</h2>
				{note && (
					<p className={styles.muted} data-flx="soverix-server-home.section.note">
						{serverHomeText(note)}
					</p>
				)}
			</div>
			{children}
		</section>
	);
});

/** What stands in place of a list that cannot be shown. */
const Status: React.FC<{state: string; text?: string}> = observer(({state, text}) => (
	<p
		className={styles.status}
		role={state === 'error' ? 'alert' : undefined}
		aria-busy={state === 'loading' || undefined}
		data-flx="soverix-server-home.status.text"
	>
		{text ?? serverHomeText(state as ServerHomeTextKey)}
	</p>
));

/** The content of the page is never wider than this (.inner). */
const COVER_MAX_CSS_WIDTH = 800;

function useCoverUrl(guild: Guild, cover: SoverixHomeCover | null | undefined): string | null {
	const animate = useShouldAnimate({
		kind: 'banner',
		isAnimated: cover?.hash.startsWith('a_') ?? false,
		isHovering: true,
	});
	// On phones the sides of the image hang over.
	const cssWidth = Math.min(
		window.innerWidth * (SOVERIX_HOME_COVER_ASPECT / SOVERIX_HOME_COVER_PHONE_ASPECT),
		COVER_MAX_CSS_WIDTH,
	);
	if (cover) {
		const image = {id: cover.id, banner: cover.hash};
		return AvatarUtils.getGuildBannerURL(image, animate && !Accessibility.useReducedMotion, cssWidth);
	}
	return guild.banner ? AvatarUtils.getGuildBannerURL({id: guild.id, banner: guild.banner}, false, cssWidth) : null;
}

const Hero: React.FC<{guild: Guild; cover: SoverixHomeCover | null | undefined}> = observer(({guild, cover}) => {
	useEffect(() => GuildCount.requestCounts(guild.id), [guild.id]);
	const counts = GuildCount.getCounts(guild.id);
	const banner = useCoverUrl(guild, cover);
	const count = (value: number) => formatNumber(value, getFormattingLocale());
	return (
		<header className={styles.hero} data-flx="soverix-server-home.hero.header">
			<div className={styles.heroCover} aria-hidden="true" data-flx="soverix-server-home.hero.cover">
				{banner && <img className={styles.heroBanner} src={banner} alt="" data-flx="soverix-server-home.hero.banner" />}
			</div>
			<div className={styles.heroBody} data-flx="soverix-server-home.hero.body">
				<GuildIcon
					id={guild.id}
					name={guild.name}
					icon={guild.icon}
					sizePx={80}
					maxAcronymLength={3}
					className={styles.heroIcon}
					data-flx="soverix-server-home.hero.icon"
				/>
				<div className={styles.heroText} data-flx="soverix-server-home.hero.text">
					<span className={styles.heroWelcome} data-flx="soverix-server-home.hero.welcome">
						{serverHomeText('welcome')}
					</span>
					<h1 className={styles.heroName} dir="auto" data-flx="soverix-server-home.hero.name">
						{guild.name}
					</h1>
					<div className={styles.heroCounts} data-flx="soverix-server-home.hero.counts">
						<span data-flx="soverix-server-home.hero.members">
							{serverHomeText('members', {count: count(counts?.memberCount ?? guild.memberCount)})}
						</span>
						{counts && counts.onlineCount > 0 && (
							<span className={styles.heroOnline} data-flx="soverix-server-home.hero.online">
								{serverHomeText('online', {count: count(counts.onlineCount)})}
							</span>
						)}
					</div>
				</div>
			</div>
		</header>
	);
});

const LinkButton: React.FC<{guildId: string; link: SoverixHomeLink; onLeave?: () => void}> = observer(
	({guildId, link: {label, url, channel_id: channelId}, onLeave}) => {
		const target = url ? soverixHomeLinkHost(url) : (Channels.getChannel(channelId ?? '')?.name ?? '');
		const TargetIcon = url ? ArrowSquareOutIcon : HashIcon;
		const content = (
			<>
				<span className={styles.linkLabel} dir="auto" data-flx="soverix-server-home.link-button.label">
					{label}
				</span>
				<span className={styles.linkTarget} data-flx="soverix-server-home.link-button.target">
					<TargetIcon size={remFromPx(14)} aria-hidden data-flx="soverix-server-home.link-button.icon" />
					<span className={styles.linkTargetText} data-flx="soverix-server-home.link-button.target-text">
						{target}
					</span>
				</span>
			</>
		);
		if (url === null) {
			return (
				<button
					type="button"
					className={styles.link}
					onClick={() => {
						onLeave?.();
						NavigationCommands.selectChannel(guildId, channelId);
					}}
					data-flx="soverix-server-home.link-button.open-channel"
				>
					{content}
				</button>
			);
		}
		return (
			<a
				className={styles.link}
				href={url}
				target="_blank"
				rel="noopener noreferrer"
				onClick={(event) => {
					if (isTrustedExternalUrl(url)) return;
					event.preventDefault();
					openExternalUrlWithWarning(url);
				}}
				data-flx="soverix-server-home.link-button.open-website"
			>
				{content}
			</a>
		);
	},
);

const toTeam = (block: SoverixHomeBlock): Array<HomeTeamPerson> =>
	(block.team ?? []).flatMap(({title, member}) => (member ? [{...toHomePerson(member), title}] : []));

/** The page itself, also in the preview of the settings. */
export const ServerHomeView: React.FC<ServerHomeViewProps> = observer(
	({guild, blocks, cover, ranking, newcomers, team, contact, samples, onLeave}) => {
		useLingui();
		const render = (block: SoverixHomeBlock) => {
			switch (block.type) {
				case 'hero':
					return <Hero guild={guild} cover={cover} data-flx="soverix-server-home.server-home-view.hero" />;
				case 'notice':
					return (
						<Section title="noticeTitle" data-flx="soverix-server-home.server-home-view.notice">
							<div
								className={clsx(markupStyles.markup, styles.notice)}
								dir="auto"
								data-flx="soverix-server-home.server-home-view.notice-text"
							>
								<SafeMarkdown
									content={block.text ?? ''}
									options={{context: MarkdownContext.STANDARD_WITHOUT_JUMBO, guildId: guild.id}}
									data-flx="soverix-server-home.server-home-view.markdown"
								/>
							</div>
						</Section>
					);
				case 'ranking':
					return (
						<Section
							title="rankingTitle"
							sample={samples?.includes(block.type)}
							note={ranking.state === 'locked' ? undefined : 'rankingNote'}
							data-flx="soverix-server-home.server-home-view.ranking"
						>
							{ranking.state === 'ready' ? (
								<>
									<ServerHomeRanking
										guildId={guild.id}
										people={ranking.people}
										data-flx="soverix-server-home.server-home-view.ranking-list"
									/>
									{ranking.own !== undefined && (
										<ServerHomeOwnRank
											own={ranking.own}
											off={ranking.ownOff}
											data-flx="soverix-server-home.server-home-view.own-rank"
										/>
									)}
								</>
							) : (
								<Status
									state={ranking.state}
									text={ranking.state === 'error' ? ranking.text : undefined}
									data-flx="soverix-server-home.server-home-view.ranking-status"
								/>
							)}
						</Section>
					);
				case 'newcomers':
					return (
						<Section
							title="newcomersTitle"
							sample={samples?.includes(block.type)}
							note={newcomers.state === 'ready' && newcomers.people.length > 0 ? 'newcomersNote' : undefined}
							data-flx="soverix-server-home.server-home-view.newcomers"
						>
							{newcomers.state === 'ready' && newcomers.people.length > 0 ? (
								<ServerHomeNewcomers
									guildId={guild.id}
									people={newcomers.people}
									data-flx="soverix-server-home.server-home-view.newcomers-list"
								/>
							) : (
								<Status
									state={newcomers.state === 'ready' ? 'newcomersEmpty' : newcomers.state}
									text={newcomers.state === 'error' ? newcomers.text : undefined}
									data-flx="soverix-server-home.server-home-view.newcomers-status"
								/>
							)}
						</Section>
					);
				case 'team':
					return (
						<Section
							title="teamTitle"
							sample={samples?.includes(block.type)}
							data-flx="soverix-server-home.server-home-view.team"
						>
							<ServerHomeTeam
								guildId={guild.id}
								people={team ?? toTeam(block)}
								data-flx="soverix-server-home.server-home-view.team-list"
							/>
						</Section>
					);
				case 'contact':
					return (
						<Section
							title="contactTitle"
							sample={samples?.includes(block.type)}
							data-flx="soverix-server-home.server-home-view.contact"
						>
							<ServerHomeContact
								email={contact?.email ?? block.email ?? null}
								profiles={contact?.profiles ?? block.profiles ?? []}
								data-flx="soverix-server-home.server-home-view.contact-list"
							/>
						</Section>
					);
				case 'links':
					return (
						<Section title="linksTitle" data-flx="soverix-server-home.server-home-view.links">
							<ul className={styles.links} data-flx="soverix-server-home.server-home-view.links-list">
								{(block.links ?? []).map((link, index) => (
									<li key={index} className={styles.linkItem} data-flx="soverix-server-home.server-home-view.link-item">
										<LinkButton
											guildId={guild.id}
											link={link}
											onLeave={onLeave}
											data-flx="soverix-server-home.server-home-view.link"
										/>
									</li>
								))}
							</ul>
						</Section>
					);
			}
		};
		return (
			<div className={styles.blocks} data-flx="soverix-server-home.server-home-view.blocks">
				{blocks.map((block) => (
					<div key={block.type} className={styles.block} data-flx="soverix-server-home.server-home-view.block">
						{render(block)}
					</div>
				))}
			</div>
		);
	},
);

interface ContinueButtonProps {
	guildId: string;
	channelName: string;
	channelId: string;
	onLeave?: () => void;
}

/** Leads whoever has just joined to the channel of their invite. */
export const ServerHomeContinue: React.FC<ContinueButtonProps> = observer(
	({guildId, channelId, channelName, onLeave}) => {
		useLingui();
		return (
			<div className={styles.continue} data-flx="soverix-server-home.server-home-continue.row">
				<span className={styles.continueHint} data-flx="soverix-server-home.server-home-continue.hint">
					{serverHomeText('continueHint')}
				</span>
				<button
					type="button"
					className={styles.continueButton}
					onClick={() => {
						onLeave?.();
						NavigationCommands.selectChannel(guildId, channelId);
					}}
					data-flx="soverix-server-home.server-home-continue.button.continue"
				>
					<span className={styles.continueText} data-flx="soverix-server-home.server-home-continue.text">
						{serverHomeText('continueTo', {channel: channelName})}
					</span>
					<ArrowRightIcon size={remFromPx(18)} aria-hidden data-flx="soverix-server-home.server-home-continue.icon" />
				</button>
			</div>
		);
	},
);
