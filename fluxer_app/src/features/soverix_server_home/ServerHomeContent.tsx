// SPDX-License-Identifier: AGPL-3.0-or-later

import {StatusSlate} from '@app/features/app/components/dialogs/shared/StatusSlate';
import Channels from '@app/features/channel/state/Channels';
import type {Guild} from '@app/features/guild/models/Guild';
import Guilds from '@app/features/guild/state/Guilds';
import GuildMembers from '@app/features/member/state/GuildMembers';
import Permission from '@app/features/permissions/state/Permission';
import SessionManager from '@app/features/platform/state/AuthSession';
import {Logger} from '@app/features/platform/utils/AppLogger';
import styles from '@app/features/soverix_server_home/ServerHome.module.css';
import {ServerHomeApi, serverHomeErrorText} from '@app/features/soverix_server_home/ServerHomeApi';
import {serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import {toHomePerson} from '@app/features/soverix_server_home/ServerHomePeople';
import ServerHomes from '@app/features/soverix_server_home/ServerHomes';
import {
	type HomeNewcomers,
	type HomeRanking,
	ServerHomeContinue,
	ServerHomeView,
} from '@app/features/soverix_server_home/ServerHomeView';
import {Spinner} from '@app/features/ui/components/Spinner';
import Users from '@app/features/user/state/Users';
import {getFormattedShortDate} from '@app/features/user/utils/DateFormatting';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import type {
	SoverixHomeNewcomersResponse,
	SoverixHomeRankingResponse,
} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';
import {useLingui} from '@lingui/react';
import {HouseIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useState} from 'react';

const logger = new Logger('ServerHome');
/** Opening the page asks again after this long. */
const PAGE_MAX_AGE_MS = 30_000;

type Loaded<T> = {state: 'loading'} | {state: 'error'; text: string} | T;

/** Loads a list of people while the page has its block. `key`: load again when it changes. */
function usePeople<T extends object>(
	active: boolean,
	key: string,
	load: () => Promise<T>,
	membersOf: (response: T) => ReadonlyArray<Parameters<typeof toHomePerson>[0]>,
): Loaded<T> {
	const [loaded, setLoaded] = useState<Loaded<T>>({state: 'loading'});
	useEffect(() => {
		if (!active) return;
		let cancelled = false;
		setLoaded({state: 'loading'});
		load().then(
			(response) => {
				if (cancelled) return;
				Users.cacheUsers(membersOf(response).map(({user}) => user));
				setLoaded(response);
			},
			(error) => {
				logger.warn('Could not load the people of a home page', error);
				if (!cancelled) setLoaded({state: 'error', text: serverHomeErrorText(error)});
			},
		);
		return () => {
			cancelled = true;
		};
	}, [active, key]);
	return loaded;
}

const toRanking = (loaded: Loaded<SoverixHomeRankingResponse>): HomeRanking =>
	loaded.state === 'ready'
		? {
				state: 'ready',
				people: loaded.entries.map((entry) => ({...toHomePerson(entry), rank: entry.rank, share: entry.share})),
				own: loaded.own,
				ownOff: loaded.own_off,
			}
		: loaded;

const toNewcomers = (loaded: Loaded<SoverixHomeNewcomersResponse>): HomeNewcomers =>
	loaded.state === 'ready'
		? {
				state: 'ready',
				people: loaded.members.map((member) => ({
					...toHomePerson(member),
					joined: getFormattedShortDate(member.joined_at),
				})),
			}
		: loaded;

/** The channel of the invite, when this member can see it. */
function findContinueChannel(guild: Guild): {id: string; name: string} | null {
	const channel = Channels.getChannel(ServerHomes.getContinueChannelId(guild.id) ?? '');
	if (!channel?.name || channel.guildId !== guild.id || !Permission.can(Permissions.VIEW_CHANNEL, channel)) return null;
	return {id: channel.id, name: channel.name};
}

interface ServerHomeContentProps {
	guildId: string;
	onLeave?: () => void;
}

/** The home page of a community with its data, in the page and in the modal. */
export const ServerHomeContent: React.FC<ServerHomeContentProps> = observer(({guildId, onLeave}) => {
	useLingui();
	const guild = Guilds.getGuild(guildId);
	const home = ServerHomes.getHome(guildId);
	const shown = ServerHomes.isShown(guildId);
	// The role that opens the names may arrive while the page is open.
	const roles = [...(GuildMembers.getMember(guildId, SessionManager.userId)?.roles ?? [])].sort().join();
	const key = `${guildId}:${roles}`;
	const [asked, setAsked] = useState(false);
	useEffect(() => {
		let active = true;
		void ServerHomes.ensureHome(guildId, PAGE_MAX_AGE_MS).finally(() => active && setAsked(true));
		return () => {
			active = false;
		};
	}, [guildId, roles]);
	const has = (type: string) => shown && Boolean(home?.blocks.some((block) => block.type === type));
	const ranking = usePeople(
		has('ranking'),
		key,
		() => ServerHomeApi.ranking(guildId),
		(response) => (response.state === 'ready' ? response.entries : []),
	);
	const newcomers = usePeople(
		has('newcomers'),
		key,
		() => ServerHomeApi.newcomers(guildId),
		(response) => (response.state === 'ready' ? response.members : []),
	);
	if (!guild || !home || !shown) {
		return (
			<div className={styles.unavailable} data-flx="soverix-server-home.server-home-content.unavailable">
				{asked ? (
					<StatusSlate
						Icon={HouseIcon}
						title={serverHomeText('unavailableTitle')}
						description={serverHomeText('unavailableText')}
						data-flx="soverix-server-home.server-home-content.status-slate"
					/>
				) : (
					<Spinner data-flx="soverix-server-home.server-home-content.spinner" />
				)}
			</div>
		);
	}
	const next = findContinueChannel(guild);
	return (
		<div className={styles.page} data-flx="soverix-server-home.server-home-content.page">
			<div className={styles.inner} data-flx="soverix-server-home.server-home-content.inner">
				{next && (
					<ServerHomeContinue
						guildId={guildId}
						channelId={next.id}
						channelName={next.name}
						onLeave={onLeave}
						data-flx="soverix-server-home.server-home-content.continue"
					/>
				)}
				<ServerHomeView
					guild={guild}
					blocks={home.blocks}
					cover={home.cover}
					ranking={toRanking(ranking)}
					newcomers={toNewcomers(newcomers)}
					onLeave={onLeave}
					data-flx="soverix-server-home.server-home-content.view"
				/>
			</div>
		</div>
	);
});
