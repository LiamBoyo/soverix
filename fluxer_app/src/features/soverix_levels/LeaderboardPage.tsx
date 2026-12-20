// SPDX-License-Identifier: AGPL-3.0-or-later

import {ChannelHeader} from '@app/features/channel/components/ChannelHeader';
import listStyles from '@app/features/messaging/components/pages/MessageListPage.module.css';
import SessionManager from '@app/features/platform/state/AuthSession';
import {Logger} from '@app/features/platform/utils/AppLogger';
import LevelAccess from '@app/features/soverix_levels/LevelAccess';
import {LevelApi, levelErrorText} from '@app/features/soverix_levels/LevelApi';
import {levelText, pageLabel, rankLabel, xpLabel} from '@app/features/soverix_levels/LevelMessages';
import styles from '@app/features/soverix_levels/Levels.module.css';
import {RankCard} from '@app/features/soverix_levels/RankCard';
import {Button} from '@app/features/ui/button/Button';
import {Avatar} from '@app/features/ui/components/Avatar';
import {Scroller} from '@app/features/ui/components/Scroller';
import * as UserProfileCommands from '@app/features/user/commands/UserProfileCommands';
import Users from '@app/features/user/state/Users';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import type {SoverixLeaderboardResponse} from '@fluxer/schema/src/domains/user/SoverixLevelSchemas';
import {useLingui} from '@lingui/react';
import {TrophyIcon} from '@phosphor-icons/react';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import {useEffect, useState} from 'react';

const logger = new Logger('LeaderboardPage');

type BoardState =
	| {state: 'loading'}
	| {state: 'error'; text: string}
	| {state: 'shown'; board: SoverixLeaderboardResponse};

const LeaderboardRow = observer(
	({entry, own}: {entry: SoverixLeaderboardResponse['entries'][number]; own: boolean}) => {
		const user = Users.getUser(entry.user.id);
		const name = user ? NicknameUtils.getDisplayName(user) : entry.user.username;
		return (
			<li className={clsx(styles.row, own && styles.rowOwn)} data-flx="soverix-levels.leaderboard-row.row">
				<span className={styles.rowRank} data-flx="soverix-levels.leaderboard-row.rank">
					{rankLabel(entry.rank)}
				</span>
				<button
					type="button"
					className={styles.rowUser}
					onClick={() => UserProfileCommands.openUserProfile(entry.user.id)}
					data-flx="soverix-levels.leaderboard-row.user-button.open-profile"
				>
					{user && <Avatar user={user} size={32} data-flx="soverix-levels.leaderboard-row.avatar" />}
					<span className={styles.rowUserName} data-flx="soverix-levels.leaderboard-row.user-name">
						{name}
					</span>
				</button>
				<span className={styles.rowLevel} data-flx="soverix-levels.leaderboard-row.level">
					{entry.level}
				</span>
				<span className={styles.rowXp} data-flx="soverix-levels.leaderboard-row.xp">
					{xpLabel(entry.total_xp)}
				</span>
			</li>
		);
	},
);

/** The global leaderboard: the top 1000, 50 a page, with the own card on top. Signed-in users only. */
export const LeaderboardPage = observer(() => {
	useLingui();
	const enabled = LevelAccess.enabled;
	const ownId = SessionManager.userId;
	const [page, setPage] = useState(1);
	const [board, setBoard] = useState<BoardState>({state: 'loading'});
	useEffect(() => {
		LevelAccess.ensure();
		if (!enabled) return;
		let cancelled = false;
		setBoard({state: 'loading'});
		LevelApi.leaderboard(page)
			.then((response) => {
				if (cancelled) return;
				Users.cacheUsers(response.entries.map((entry) => entry.user));
				setBoard({state: 'shown', board: response});
			})
			.catch((failure) => {
				logger.warn('Could not load the leaderboard', failure);
				if (!cancelled) setBoard({state: 'error', text: levelErrorText(failure)});
			});
		return () => {
			cancelled = true;
		};
	}, [enabled, page]);
	const leftContent = (
		<div className={listStyles.header} data-flx="soverix-levels.leaderboard-page.header">
			<TrophyIcon weight="fill" className={styles.headerIcon} data-flx="soverix-levels.leaderboard-page.header-icon" />
			<span className={listStyles.title} data-flx="soverix-levels.leaderboard-page.title">
				{levelText('navLabel')}
			</span>
		</div>
	);
	const pageCount = board.state === 'shown' ? Math.max(1, board.board.page_count) : 1;
	return (
		<div className={listStyles.container} data-flx="soverix-levels.leaderboard-page.container">
			<ChannelHeader
				leftContent={leftContent}
				showPins={false}
				data-flx="soverix-levels.leaderboard-page.channel-header"
			/>
			<div className={listStyles.content} data-flx="soverix-levels.leaderboard-page.content">
				<Scroller className={styles.scroller} data-flx="soverix-levels.leaderboard-page.scroller">
					<div className={styles.pageInner} data-flx="soverix-levels.leaderboard-page.inner">
						<h2 className={styles.pageTitle} data-flx="soverix-levels.leaderboard-page.page-title">
							{levelText('pageTitle')}
						</h2>
						<p className={styles.pageDescription} data-flx="soverix-levels.leaderboard-page.description">
							{levelText('pageDescription')}
						</p>
						{!enabled && (
							<div className={styles.status} data-flx="soverix-levels.leaderboard-page.disabled">
								{levelText('errorDisabled')}
							</div>
						)}
						{enabled && ownId && (
							<RankCard userId={ownId} className={styles.ownCard} data-flx="soverix-levels.leaderboard-page.own-card" />
						)}
						{enabled && board.state === 'loading' && (
							<div className={styles.status} aria-busy="true" data-flx="soverix-levels.leaderboard-page.loading">
								{levelText('loading')}
							</div>
						)}
						{enabled && board.state === 'error' && (
							<div className={styles.status} role="alert" data-flx="soverix-levels.leaderboard-page.error">
								{board.text}
							</div>
						)}
						{enabled && board.state === 'shown' && board.board.entries.length === 0 && (
							<div className={styles.status} data-flx="soverix-levels.leaderboard-page.empty">
								{levelText('empty')}
							</div>
						)}
						{enabled && board.state === 'shown' && board.board.entries.length > 0 && (
							<ol className={styles.list} data-flx="soverix-levels.leaderboard-page.list">
								<li
									className={clsx(styles.row, styles.rowHeader)}
									aria-hidden="true"
									data-flx="soverix-levels.leaderboard-page.list-header"
								>
									<span data-flx="soverix-levels.leaderboard-page.column-rank">{levelText('columnRank')}</span>
									<span data-flx="soverix-levels.leaderboard-page.column-user">{levelText('columnUser')}</span>
									<span className={styles.rowLevel} data-flx="soverix-levels.leaderboard-page.column-level">
										{levelText('columnLevel')}
									</span>
									<span className={styles.rowXp} data-flx="soverix-levels.leaderboard-page.column-xp">
										{levelText('columnXp')}
									</span>
								</li>
								{board.board.entries.map((entry) => (
									<LeaderboardRow
										key={entry.user.id}
										entry={entry}
										own={entry.user.id === ownId}
										data-flx="soverix-levels.leaderboard-page.leaderboard-row"
									/>
								))}
							</ol>
						)}
						{enabled && board.state === 'shown' && pageCount > 1 && (
							<div className={styles.pager} data-flx="soverix-levels.leaderboard-page.pager">
								<Button
									small
									variant="secondary"
									disabled={page <= 1}
									onClick={() => setPage((current) => Math.max(1, current - 1))}
									data-flx="soverix-levels.leaderboard-page.button.previous-page"
								>
									{levelText('previousPage')}
								</Button>
								<span data-flx="soverix-levels.leaderboard-page.page-label">{pageLabel(page, pageCount)}</span>
								<Button
									small
									variant="secondary"
									disabled={page >= pageCount}
									onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
									data-flx="soverix-levels.leaderboard-page.button.next-page"
								>
									{levelText('nextPage')}
								</Button>
							</div>
						)}
					</div>
				</Scroller>
			</div>
		</div>
	);
});
