// SPDX-License-Identifier: AGPL-3.0-or-later

import {ChannelHeader} from '@app/features/channel/components/ChannelHeader';
import listStyles from '@app/features/messaging/components/pages/MessageListPage.module.css';
import {useLocation} from '@app/features/platform/components/router/RouterReact';
import {SocialComposer} from '@app/features/soverix_social/components/SocialComposer';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {SocialPostCard} from '@app/features/soverix_social/components/SocialPostCard';
import {
	isBlockedByMe,
	openSocialFeed,
	SOCIAL_POST_PARAM,
	SOCIAL_USER_PARAM,
	SocialAvatar,
	SocialUserName,
} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialAccess} from '@app/features/soverix_social/state/SocialAccess';
import {type PostList, SocialFeed} from '@app/features/soverix_social/state/SocialFeed';
import {Button} from '@app/features/ui/button/Button';
import {Scroller} from '@app/features/ui/components/Scroller';
import {Spinner} from '@app/features/ui/components/Spinner';
import * as UserProfileCommands from '@app/features/user/commands/UserProfileCommands';
import Users from '@app/features/user/state/Users';
import {useLingui} from '@lingui/react/macro';
import {ArrowClockwiseIcon, ArrowLeftIcon, LockSimpleIcon, NewspaperIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useMemo} from 'react';

const SNOWFLAKE = /^\d{1,20}$/;

type SocialView = {kind: 'feed'} | {kind: 'post'; postId: string} | {kind: 'wall'; userId: string};

function viewFromSearch(search: string): SocialView {
	const params = new URLSearchParams(search);
	const postId = params.get(SOCIAL_POST_PARAM);
	if (postId && SNOWFLAKE.test(postId)) return {kind: 'post', postId};
	const userId = params.get(SOCIAL_USER_PARAM);
	if (userId && SNOWFLAKE.test(userId)) return {kind: 'wall', userId};
	return {kind: 'feed'};
}

/** Posts of a list, without authors the viewer just blocked in Fluxer. */
const PostListView = observer(({list, empty}: {list: PostList; empty: React.ReactNode}) => {
	const {i18n} = useLingui();
	const posts = list.posts.filter((post) => !isBlockedByMe(post.author_id));
	return (
		<>
			{list.loading && !list.loadedOnce && (
				<div className={styles.centered} data-flx="soverix-social.post-list-view.loading">
					<Spinner data-flx="soverix-social.post-list-view.spinner" />
				</div>
			)}
			{list.error && !list.loadedOnce && !list.loading && (
				<div className={styles.centered} data-flx="soverix-social.post-list-view.error">
					<span className={styles.muted} data-flx="soverix-social.post-list-view.error-text">
						{i18n._(S.feedError)}
					</span>
					<Button
						small
						fitContent
						variant="secondary"
						onClick={() => void list.reload()}
						data-flx="soverix-social.post-list-view.button.reload"
					>
						{i18n._(S.retry)}
					</Button>
				</div>
			)}
			{posts.map((post) => (
				<SocialPostCard key={post.id} post={post} data-flx="soverix-social.post-list-view.social-post-card" />
			))}
			{list.loadedOnce && posts.length === 0 && empty}
			{list.hasMore && posts.length > 0 && (
				<div className={styles.centered} data-flx="soverix-social.post-list-view.load-more">
					<Button
						small
						fitContent
						variant="secondary"
						submitting={list.loadingMore}
						onClick={() => void list.loadMore()}
						data-flx="soverix-social.post-list-view.button.load-more"
					>
						{i18n._(S.feedLoadMore)}
					</Button>
				</div>
			)}
			{list.loadedOnce && !list.hasMore && posts.length > 0 && (
				<div className={styles.centered} data-flx="soverix-social.post-list-view.end">
					<span className={styles.muted} data-flx="soverix-social.post-list-view.end-text">
						{i18n._(S.feedEnd)}
					</span>
				</div>
			)}
		</>
	);
});

const SinglePostView = observer(({postId}: {postId: string}) => {
	const {i18n} = useLingui();
	useEffect(() => {
		SocialFeed.showSingle(postId);
	}, [postId]);
	const single = SocialFeed.single;
	if (single === null || single.postId !== postId || (single.loading && single.post === null)) {
		return (
			<div className={styles.centered} data-flx="soverix-social.single-post-view.loading">
				<Spinner data-flx="soverix-social.single-post-view.spinner" />
			</div>
		);
	}
	if (single.post === null || single.unavailable || isBlockedByMe(single.post.author_id)) {
		return (
			<div className={styles.centered} data-flx="soverix-social.single-post-view.unavailable">
				<span className={styles.muted} data-flx="soverix-social.single-post-view.unavailable-text">
					{i18n._(single.error !== null ? S.feedError : S.errorUnavailable)}
				</span>
				{single.error !== null && (
					<Button
						small
						fitContent
						variant="secondary"
						onClick={() => void single.load()}
						data-flx="soverix-social.single-post-view.button.retry"
					>
						{i18n._(S.retry)}
					</Button>
				)}
			</div>
		);
	}
	return <SocialPostCard post={single.post} data-flx="soverix-social.single-post-view.social-post-card" />;
});

const WallView = observer(({userId}: {userId: string}) => {
	const {i18n} = useLingui();
	useEffect(() => {
		SocialFeed.showWall(userId);
	}, [userId]);
	const wall = SocialFeed.wall;
	const isMe = Users.currentUserId === userId;
	return (
		<>
			<div className={styles.card} data-flx="soverix-social.wall-view.header">
				<div className={styles.wallHeader} data-flx="soverix-social.wall-view.wall-header">
					<SocialAvatar userId={userId} size={56} data-flx="soverix-social.wall-view.social-avatar" />
					<div className={styles.postMeta} data-flx="soverix-social.wall-view.meta">
						<SocialUserName userId={userId} data-flx="soverix-social.wall-view.social-user-name" />
					</div>
					<Button
						small
						fitContent
						variant="secondary"
						onClick={() => UserProfileCommands.openUserProfile(userId)}
						data-flx="soverix-social.wall-view.button.view-profile"
					>
						{i18n._(S.viewProfile)}
					</Button>
				</div>
			</div>
			{wall?.userId === userId && (
				<PostListView
					list={wall.list}
					empty={
						<div className={styles.centered} data-flx="soverix-social.wall-view.empty">
							<span className={styles.muted} data-flx="soverix-social.wall-view.empty-text">
								{i18n._(S.wallEmpty)}
							</span>
							{!isMe && (
								<span className={styles.muted} data-flx="soverix-social.wall-view.friends-only">
									{i18n._(S.wallFriendsOnly)}
								</span>
							)}
						</div>
					}
					data-flx="soverix-social.wall-view.post-list-view"
				/>
			)}
		</>
	);
});

export const SocialPage = observer(() => {
	const {i18n} = useLingui();
	const feed = SocialFeed;
	const location = useLocation();
	const view = useMemo(() => viewFromSearch(location.search), [location.search]);

	const access = SocialAccess.status;

	useEffect(() => {
		SocialAccess.ensure();
	}, []);
	// The feed only starts once the service has said this account may use Social.
	useEffect(() => (access === 'enabled' ? feed.attach() : undefined), [feed, access]);

	const handleScroll = useCallback(
		(event: React.UIEvent<HTMLDivElement>) => {
			const target = event.currentTarget;
			if ((target.scrollTop + target.offsetHeight) / target.scrollHeight > 0.8) {
				if (view.kind === 'feed') void feed.feed.loadMore();
				else if (view.kind === 'wall' && feed.wall?.userId === view.userId) void feed.wall.list.loadMore();
			}
		},
		[feed, view],
	);

	const refresh = () => {
		if (view.kind === 'post') {
			void feed.single?.load();
			void feed.thread(view.postId).load();
		} else if (view.kind === 'wall') {
			feed.showWall(view.userId);
		} else {
			void (feed.feed.loadedOnce ? feed.feed.refresh() : feed.feed.reload());
		}
	};

	const leftContent = (
		<div className={listStyles.header} data-flx="soverix-social.social-page.header">
			{view.kind === 'feed' ? (
				<NewspaperIcon weight="fill" className={styles.headerIcon} data-flx="soverix-social.social-page.header-icon" />
			) : (
				<button
					type="button"
					className={styles.iconButton}
					onClick={openSocialFeed}
					aria-label={i18n._(S.backToFeed)}
					title={i18n._(S.backToFeed)}
					data-flx="soverix-social.social-page.icon-button.back"
				>
					<ArrowLeftIcon data-flx="soverix-social.social-page.arrow-left-icon" />
				</button>
			)}
			<span className={listStyles.title} data-flx="soverix-social.social-page.title">
				{i18n._(view.kind === 'post' ? S.singlePostTitle : S.pageTitle)}
			</span>
			{access === 'enabled' && (
				<button
					type="button"
					className={styles.iconButton}
					onClick={refresh}
					aria-label={i18n._(S.refresh)}
					title={i18n._(S.refresh)}
					data-flx="soverix-social.social-page.icon-button.refresh"
				>
					<ArrowClockwiseIcon data-flx="soverix-social.social-page.arrow-clockwise-icon" />
				</button>
			)}
		</div>
	);

	return (
		<div className={listStyles.container} data-flx="soverix-social.social-page.container">
			<ChannelHeader leftContent={leftContent} showPins={false} data-flx="soverix-social.social-page.channel-header" />
			<div className={listStyles.content} data-flx="soverix-social.social-page.content">
				<Scroller
					className={styles.scroller}
					onScroll={handleScroll}
					key={`soverix-social-scroller-${view.kind}`}
					data-flx="soverix-social.social-page.scroller"
				>
					<div className={styles.column} data-flx="soverix-social.social-page.column">
						{access === 'disabled' && (
							<div className={styles.centered} data-flx="soverix-social.social-page.not-enabled">
								<LockSimpleIcon className={styles.emptyIcon} data-flx="soverix-social.social-page.not-enabled-icon" />
								<h3 className={styles.emptyTitle} data-flx="soverix-social.social-page.not-enabled-title">
									{i18n._(S.notEnabledTitle)}
								</h3>
								<span className={styles.muted} data-flx="soverix-social.social-page.not-enabled-description">
									{i18n._(S.notEnabledDescription)}
								</span>
							</div>
						)}
						{access === 'unknown' && !SocialAccess.loadFailed && (
							<div className={styles.centered} data-flx="soverix-social.social-page.access-loading">
								<Spinner data-flx="soverix-social.social-page.access-spinner" />
							</div>
						)}
						{access === 'unknown' && SocialAccess.loadFailed && (
							<div className={styles.centered} data-flx="soverix-social.social-page.access-error">
								<span className={styles.muted} data-flx="soverix-social.social-page.access-error-text">
									{i18n._(S.feedError)}
								</span>
								<Button
									small
									fitContent
									variant="secondary"
									onClick={() => SocialAccess.retryNow()}
									data-flx="soverix-social.social-page.button.retry-access"
								>
									{i18n._(S.retry)}
								</Button>
							</div>
						)}
						{access === 'enabled' && view.kind === 'feed' && (
							<>
								<SocialComposer data-flx="soverix-social.social-page.social-composer" />
								<PostListView
									list={feed.feed}
									empty={
										<div className={styles.centered} data-flx="soverix-social.social-page.empty">
											<NewspaperIcon className={styles.emptyIcon} data-flx="soverix-social.social-page.empty-icon" />
											<h3 className={styles.emptyTitle} data-flx="soverix-social.social-page.empty-title">
												{i18n._(S.feedEmptyTitle)}
											</h3>
											<span className={styles.muted} data-flx="soverix-social.social-page.empty-description">
												{i18n._(S.feedEmptyDescription)}
											</span>
										</div>
									}
									data-flx="soverix-social.social-page.post-list-view"
								/>
							</>
						)}
						{access === 'enabled' && view.kind === 'post' && (
							<SinglePostView postId={view.postId} data-flx="soverix-social.social-page.single-post-view" />
						)}
						{access === 'enabled' && view.kind === 'wall' && (
							<WallView userId={view.userId} data-flx="soverix-social.social-page.wall-view" />
						)}
					</div>
				</Scroller>
			</div>
		</div>
	);
});

export default SocialPage;
