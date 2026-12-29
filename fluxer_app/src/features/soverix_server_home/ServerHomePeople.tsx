// SPDX-License-Identifier: AGPL-3.0-or-later

import SessionManager from '@app/features/platform/state/AuthSession';
import styles from '@app/features/soverix_server_home/ServerHome.module.css';
import {serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import {leaveTeamModal} from '@app/features/soverix_server_home/ServerHomeTeamModal';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {Avatar} from '@app/features/ui/components/Avatar';
import * as UserProfileCommands from '@app/features/user/commands/UserProfileCommands';
import type {User} from '@app/features/user/models/User';
import Users from '@app/features/user/state/Users';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import {SOVERIX_HOME_RANKING_DEPTH} from '@fluxer/constants/src/SoverixServerHomeConstants';
import type {SoverixHomeMember, SoverixHomeOwnRank} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';
import {useLingui} from '@lingui/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';

/** Somebody on the page. The made-up people of the preview have no user. */
export interface HomePerson {
	id: string;
	name: string;
	user: User | null;
}

export interface HomeRankedPerson extends HomePerson {
	rank: number;
	share: number;
}

export interface HomeNewPerson extends HomePerson {
	joined: string;
}

export interface HomeTeamPerson extends HomePerson {
	title: string;
}

/** The users have to be in the store already. */
export function toHomePerson({user: partial, nick}: SoverixHomeMember): HomePerson {
	const user = Users.getUser(partial.id) ?? null;
	let name = user ? NicknameUtils.getDisplayName(user) : partial.username;
	if (nick) name = NicknameUtils.formatNicknameForStreamerMode(nick);
	return {id: partial.id, name, user};
}

export const PersonAvatar: React.FC<{person: HomePerson; size: number; guildId: string}> = observer(
	({person, size, guildId}) =>
		person.user ? (
			<Avatar user={person.user} size={size} guildId={guildId} data-flx="soverix-server-home.person-avatar.avatar" />
		) : (
			<span
				className={styles.letterAvatar}
				style={{width: `${size / 16}rem`, height: `${size / 16}rem`, fontSize: `${size / 40}rem`}}
				aria-hidden="true"
				data-flx="soverix-server-home.person-avatar.letter"
			>
				{Array.from(person.name)[0]}
			</span>
		),
);

const openProfile = (person: HomePerson, guildId: string) => {
	if (person.user) UserProfileCommands.openUserProfile(person.id, guildId);
};

interface RankingProps {
	guildId: string;
	people: ReadonlyArray<HomeRankedPerson>;
}

/** The first three on steps, the others with a bar. The list is in the order of the places, also for screen readers. */
export const ServerHomeRanking: React.FC<RankingProps> = observer(({guildId, people}) => {
	useLingui();
	const podium = people.slice(0, 3);
	const others = people.slice(3);
	return (
		<>
			<ol className={styles.podium} data-flx="soverix-server-home.server-home-ranking.podium">
				{podium.map((person, index) => (
					<li
						key={person.id}
						className={styles.podiumPlace}
						data-place={index + 1}
						data-flx="soverix-server-home.server-home-ranking.podium-place"
					>
						<button
							type="button"
							className={styles.podiumPerson}
							onClick={() => openProfile(person, guildId)}
							data-flx="soverix-server-home.server-home-ranking.podium-person.open-profile"
						>
							<span className={styles.srOnly} data-flx="soverix-server-home.server-home-ranking.podium-label">
								{`${serverHomeText('place', {rank: person.rank})}: `}
							</span>
							<PersonAvatar
								person={person}
								size={index === 0 ? 72 : 56}
								guildId={guildId}
								data-flx="soverix-server-home.server-home-ranking.podium-avatar"
							/>
							<span
								className={styles.podiumName}
								dir="auto"
								data-flx="soverix-server-home.server-home-ranking.podium-name"
							>
								{person.name}
							</span>
						</button>
						<span
							className={styles.podiumStep}
							aria-hidden="true"
							data-flx="soverix-server-home.server-home-ranking.step"
						>
							<span className={styles.podiumRank} data-flx="soverix-server-home.server-home-ranking.podium-rank">
								{person.rank}
							</span>
						</span>
					</li>
				))}
			</ol>
			{others.length > 0 && (
				<ol className={styles.bars} start={4} data-flx="soverix-server-home.server-home-ranking.bars">
					{others.map((person) => (
						<li key={person.id} className={styles.barRow} data-flx="soverix-server-home.server-home-ranking.bar-row">
							<span
								className={styles.barRank}
								aria-hidden="true"
								data-flx="soverix-server-home.server-home-ranking.rank"
							>
								{person.rank}
							</span>
							<button
								type="button"
								className={styles.barPerson}
								onClick={() => openProfile(person, guildId)}
								data-flx="soverix-server-home.server-home-ranking.bar-person.open-profile"
							>
								<span className={styles.srOnly} data-flx="soverix-server-home.server-home-ranking.bar-label">
									{`${serverHomeText('place', {rank: person.rank})}: `}
								</span>
								<PersonAvatar
									person={person}
									size={32}
									guildId={guildId}
									data-flx="soverix-server-home.server-home-ranking.bar-avatar"
								/>
								<span className={styles.barName} dir="auto" data-flx="soverix-server-home.server-home-ranking.bar-name">
									{person.name}
								</span>
							</button>
							<span className={styles.bar} aria-hidden="true" data-flx="soverix-server-home.server-home-ranking.bar">
								<span
									className={styles.barFill}
									style={{width: `${person.share}%`}}
									data-flx="soverix-server-home.server-home-ranking.bar-fill"
								/>
							</span>
						</li>
					))}
				</ol>
			)}
		</>
	);
});

export const ServerHomeOwnRank: React.FC<{own: SoverixHomeOwnRank | null; off?: boolean}> = observer(({own, off}) => {
	useLingui();
	let text = serverHomeText(off ? 'ownOff' : 'ownNone');
	if (own?.rank) text = serverHomeText('ownPlace', {rank: own.rank});
	else if (own) text = serverHomeText('ownBehind', {depth: SOVERIX_HOME_RANKING_DEPTH});
	return (
		<p className={clsx(styles.own, !own && styles.muted)} data-flx="soverix-server-home.server-home-own-rank.own">
			{text}
			{own?.hidden && (
				<span className={styles.muted} data-flx="soverix-server-home.server-home-own-rank.hidden">
					{serverHomeText('ownHidden')}
				</span>
			)}
		</p>
	);
});

interface NewcomersProps {
	guildId: string;
	people: ReadonlyArray<HomeNewPerson>;
}

export const ServerHomeNewcomers: React.FC<NewcomersProps> = observer(({guildId, people}) => (
	<ul className={styles.newcomers} data-flx="soverix-server-home.server-home-newcomers.list">
		{people.map((person) => (
			<li key={person.id} className={styles.newcomer} data-flx="soverix-server-home.server-home-newcomers.item">
				<button
					type="button"
					className={styles.newcomerPerson}
					onClick={() => openProfile(person, guildId)}
					data-flx="soverix-server-home.server-home-newcomers.person.open-profile"
				>
					<PersonAvatar
						person={person}
						size={40}
						guildId={guildId}
						data-flx="soverix-server-home.server-home-newcomers.avatar"
					/>
					<span className={styles.newcomerText} data-flx="soverix-server-home.server-home-newcomers.text">
						<span className={styles.newcomerName} dir="auto" data-flx="soverix-server-home.server-home-newcomers.name">
							{person.name}
						</span>
						<span className={styles.muted} data-flx="soverix-server-home.server-home-newcomers.joined">
							{person.joined}
						</span>
					</span>
				</button>
			</li>
		))}
	</ul>
));

interface TeamProps {
	guildId: string;
	people: ReadonlyArray<HomeTeamPerson>;
}

/** Everybody can take themselves out, on their own card. */
export const ServerHomeTeam: React.FC<TeamProps> = observer(({guildId, people}) => (
	<ul className={styles.team} data-flx="soverix-server-home.server-home-team.list">
		{people.map((person) => (
			<li key={person.id} className={styles.teamCard} data-flx="soverix-server-home.server-home-team.item">
				<button
					type="button"
					className={styles.teamPerson}
					onClick={() => openProfile(person, guildId)}
					data-flx="soverix-server-home.server-home-team.person.open-profile"
				>
					<PersonAvatar
						person={person}
						size={56}
						guildId={guildId}
						data-flx="soverix-server-home.server-home-team.avatar"
					/>
					<span className={styles.teamText} data-flx="soverix-server-home.server-home-team.text">
						<span className={styles.teamName} dir="auto" data-flx="soverix-server-home.server-home-team.name">
							{person.name}
						</span>
						<span className={styles.teamTitle} dir="auto" data-flx="soverix-server-home.server-home-team.title">
							{person.title}
						</span>
					</span>
				</button>
				{person.id === SessionManager.userId && (
					<button
						type="button"
						className={styles.teamLeave}
						onClick={() => ModalCommands.push(leaveTeamModal(guildId))}
						data-flx="soverix-server-home.server-home-team.leave"
					>
						{serverHomeText('teamLeave')}
					</button>
				)}
			</li>
		))}
	</ul>
));
