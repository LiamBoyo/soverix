// SPDX-License-Identifier: AGPL-3.0-or-later

import * as MessageCommands from '@app/features/messaging/commands/MessageCommands';
import {Logger} from '@app/features/platform/utils/AppLogger';
import LevelAccess from '@app/features/soverix_levels/LevelAccess';
import {isNotPublic, LevelApi, levelErrorText} from '@app/features/soverix_levels/LevelApi';
import {levelText, rankLabel, xpLabel} from '@app/features/soverix_levels/LevelMessages';
import {LevelProgress} from '@app/features/soverix_levels/LevelProgress';
import styles from '@app/features/soverix_levels/Levels.module.css';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Avatar} from '@app/features/ui/components/Avatar';
import * as UserProfileCommands from '@app/features/user/commands/UserProfileCommands';
import Users from '@app/features/user/state/Users';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import {SOVERIX_RANK_LINK_PREFIX} from '@fluxer/constants/src/SoverixLevelConstants';
import type {SoverixRankCardResponse} from '@fluxer/schema/src/domains/user/SoverixLevelSchemas';
import * as SnowflakeUtils from '@fluxer/snowflake/src/SnowflakeUtils';
import {useLingui} from '@lingui/react';
import {makeAutoObservable, observable, runInAction} from 'mobx';
import {observer} from 'mobx-react-lite';
import {useEffect, useState} from 'react';

const logger = new Logger('RankCard');
const MAX_AGE_MS = 30_000;
const MAX_ENTRIES = 100;
/** At most this many live cards under one message. */
export const MAX_RANK_CARDS_PER_MESSAGE = 3;

const RANK_LINK_PATTERN = /(?:soverix|fluxer):\/\/rank\/(\d{1,20})(?![\w/])/gi;

/** The user ids of soverix://rank/<id> links in a text (the legacy fluxer: scheme too), without repeats. */
export function findRankLinks(content: string): Array<string> {
	const ids: Array<string> = [];
	for (const match of content.matchAll(RANK_LINK_PATTERN)) {
		const id = match[1];
		if (!ids.includes(id)) ids.push(id);
		if (ids.length >= MAX_RANK_CARDS_PER_MESSAGE) break;
	}
	return ids;
}

export const rankLinkOf = (userId: string) => `${SOVERIX_RANK_LINK_PREFIX}${userId}`;

type CardEntry = {state: 'loading'} | {state: 'error'; text: string} | {state: 'shown'; card: SoverixRankCardResponse};

/** Rank cards are live: they are fetched when drawn and kept for half a minute. */
class RankCardsStore {
	private entries = observable.map<string, CardEntry>();
	private loadedAt = new Map<string, number>();

	constructor() {
		makeAutoObservable<RankCardsStore, 'loadedAt'>(this, {loadedAt: false}, {autoBind: true});
	}

	get(userId: string): CardEntry | undefined {
		return this.entries.get(userId);
	}

	ensure(userId: string, force = false): void {
		const at = this.loadedAt.get(userId);
		if (!force && at !== undefined && Date.now() - at < MAX_AGE_MS) return;
		this.loadedAt.set(userId, Date.now());
		if (!this.entries.has(userId)) this.entries.set(userId, {state: 'loading'});
		this.trim();
		void this.load(userId);
	}

	forget(userId: string): void {
		this.loadedAt.delete(userId);
		this.entries.delete(userId);
	}

	private async load(userId: string): Promise<void> {
		try {
			const card = await LevelApi.card(userId);
			Users.cacheUsers([card.user]);
			runInAction(() => this.entries.set(userId, {state: 'shown', card}));
		} catch (error) {
			if (!isNotPublic(error)) logger.warn('Could not load a rank card', error);
			runInAction(() => this.entries.set(userId, {state: 'error', text: levelErrorText(error)}));
		}
	}

	private trim(): void {
		if (this.loadedAt.size <= MAX_ENTRIES) return;
		const oldest = [...this.loadedAt.entries()].sort((a, b) => a[1] - b[1]).slice(0, this.loadedAt.size - MAX_ENTRIES);
		for (const [userId] of oldest) this.forget(userId);
	}
}

export const RankCards = new RankCardsStore();

async function shareRankCard(channelId: string, userId: string): Promise<void> {
	try {
		const sent = await MessageCommands.send(channelId, {
			content: rankLinkOf(userId),
			nonce: SnowflakeUtils.fromTimestamp(Date.now()),
		});
		if (!sent) ToastCommands.error(levelText('errorGeneric'));
	} catch (error) {
		logger.warn('Could not share a rank card', error);
		ToastCommands.error(levelText('errorGeneric'));
	}
}

interface RankCardProps {
	userId: string;
	/** Where the Share button sends the link. Only the /rank answer (seen by the user alone) offers it. */
	shareChannelId?: string;
	guildId?: string;
	className?: string;
}

/** A live rank card: avatar, name, place on the leaderboard, level and progress. */
export const RankCard = observer(({userId, shareChannelId, guildId, className}: RankCardProps) => {
	useLingui();
	const enabled = LevelAccess.enabled;
	const [sharing, setSharing] = useState(false);
	useEffect(() => {
		LevelAccess.ensure();
		if (enabled) RankCards.ensure(userId);
	}, [enabled, userId]);
	if (!enabled) return null;
	const entry = RankCards.get(userId);
	const cardClass = className ? `${styles.card} ${className}` : styles.card;
	if (!entry || entry.state === 'loading') {
		return (
			<div className={cardClass} aria-busy="true" data-flx="soverix-levels.rank-card.card--loading">
				<span className={styles.cardPlaceholder} data-flx="soverix-levels.rank-card.placeholder">
					{levelText('loading')}
				</span>
			</div>
		);
	}
	if (entry.state === 'error') {
		return (
			<div className={cardClass} data-flx="soverix-levels.rank-card.card--error">
				<span className={styles.cardPlaceholder} data-flx="soverix-levels.rank-card.placeholder--2">
					{entry.text}
				</span>
			</div>
		);
	}
	const {card} = entry;
	const user = Users.getUser(card.user.id);
	const name = user ? NicknameUtils.getDisplayName(user) : card.user.username;
	const share = async () => {
		if (!shareChannelId) return;
		setSharing(true);
		await shareRankCard(shareChannelId, card.user.id);
		setSharing(false);
	};
	return (
		<div className={cardClass} data-flx="soverix-levels.rank-card.card">
			{user && <Avatar user={user} size={56} data-flx="soverix-levels.rank-card.avatar" />}
			<div className={styles.cardBody} data-flx="soverix-levels.rank-card.body">
				<div className={styles.cardTop} data-flx="soverix-levels.rank-card.top">
					<button
						type="button"
						className={styles.cardName}
						onClick={() => UserProfileCommands.openUserProfile(card.user.id, guildId)}
						data-flx="soverix-levels.rank-card.name-button.open-profile"
					>
						{name}
					</button>
					<span className={styles.cardRank} title={levelText('rank')} data-flx="soverix-levels.rank-card.rank">
						{card.rank === null ? levelText('notRanked') : rankLabel(card.rank)}
					</span>
				</div>
				<LevelProgress progress={card} data-flx="soverix-levels.rank-card.level-progress" />
				<span className={styles.cardNote} data-flx="soverix-levels.rank-card.note">
					{levelText('totalXp')}: {xpLabel(card.total_xp)}
				</span>
				{card.hidden && (
					<span className={styles.cardNote} data-flx="soverix-levels.rank-card.hidden-note">
						{levelText('hiddenCard')}
					</span>
				)}
				{shareChannelId && !card.hidden && (
					<div className={styles.cardActions} data-flx="soverix-levels.rank-card.actions">
						<Button
							small
							variant="secondary"
							submitting={sharing}
							onClick={() => void share()}
							data-flx="soverix-levels.rank-card.button.share"
						>
							{levelText('share')}
						</Button>
					</div>
				)}
			</div>
		</div>
	);
});
