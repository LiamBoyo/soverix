// SPDX-License-Identifier: AGPL-3.0-or-later

import {ChannelHeader} from '@app/features/channel/components/ChannelHeader';
import listStyles from '@app/features/messaging/components/pages/MessageListPage.module.css';
import {SocialComposer} from '@app/features/soverix_social/components/SocialComposer';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {SocialPostCard} from '@app/features/soverix_social/components/SocialPostCard';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialAccess} from '@app/features/soverix_social/state/SocialAccess';
import {SocialFeed} from '@app/features/soverix_social/state/SocialFeed';
import {Button} from '@app/features/ui/button/Button';
import {Scroller} from '@app/features/ui/components/Scroller';
import {Spinner} from '@app/features/ui/components/Spinner';
import {useLingui} from '@lingui/react/macro';
import {ArrowClockwiseIcon, LockSimpleIcon, NewspaperIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect} from 'react';

export const SocialPage = observer(() => {
	const {i18n} = useLingui();
	const feed = SocialFeed;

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
				void feed.loadMore();
			}
		},
		[feed],
	);

	const leftContent = (
		<div className={listStyles.header} data-flx="soverix-social.social-page.header">
			<NewspaperIcon weight="fill" className={styles.headerIcon} data-flx="soverix-social.social-page.header-icon" />
			<span className={listStyles.title} data-flx="soverix-social.social-page.title">
				{i18n._(S.pageTitle)}
			</span>
			{access === 'enabled' && (
				<button
					type="button"
					className={styles.iconButton}
					onClick={() => void (feed.loadedOnce ? feed.refresh() : feed.reload())}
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
					key="soverix-social-scroller"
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
						{access === 'enabled' && <SocialComposer data-flx="soverix-social.social-page.social-composer" />}
						{access === 'enabled' && feed.loading && !feed.loadedOnce && (
							<div className={styles.centered} data-flx="soverix-social.social-page.centered">
								<Spinner data-flx="soverix-social.social-page.spinner" />
							</div>
						)}
						{access === 'enabled' && feed.error && !feed.loadedOnce && !feed.loading && (
							<div className={styles.centered} data-flx="soverix-social.social-page.centered--2">
								<span className={styles.muted} data-flx="soverix-social.social-page.muted">
									{i18n._(S.feedError)}
								</span>
								<Button
									small
									fitContent
									variant="secondary"
									onClick={() => void feed.reload()}
									data-flx="soverix-social.social-page.button.reload"
								>
									{i18n._(S.retry)}
								</Button>
							</div>
						)}
						{access === 'enabled' &&
							feed.posts.map((post) => (
								<SocialPostCard key={post.id} post={post} data-flx="soverix-social.social-page.social-post-card" />
							))}
						{access === 'enabled' && feed.loadedOnce && feed.posts.length === 0 && (
							<div className={styles.centered} data-flx="soverix-social.social-page.centered--3">
								<NewspaperIcon className={styles.emptyIcon} data-flx="soverix-social.social-page.empty-icon" />
								<h3 className={styles.emptyTitle} data-flx="soverix-social.social-page.empty-title">
									{i18n._(S.feedEmptyTitle)}
								</h3>
								<span className={styles.muted} data-flx="soverix-social.social-page.muted--2">
									{i18n._(S.feedEmptyDescription)}
								</span>
							</div>
						)}
						{access === 'enabled' && feed.hasMore && feed.posts.length > 0 && (
							<div className={styles.centered} data-flx="soverix-social.social-page.centered--4">
								<Button
									small
									fitContent
									variant="secondary"
									submitting={feed.loadingMore}
									onClick={() => void feed.loadMore()}
									data-flx="soverix-social.social-page.button.load-more"
								>
									{i18n._(S.feedLoadMore)}
								</Button>
							</div>
						)}
						{access === 'enabled' && feed.loadedOnce && !feed.hasMore && feed.posts.length > 0 && (
							<div className={styles.centered} data-flx="soverix-social.social-page.centered--5">
								<span className={styles.muted} data-flx="soverix-social.social-page.muted--3">
									{i18n._(S.feedEnd)}
								</span>
							</div>
						)}
					</div>
				</Scroller>
			</div>
		</div>
	);
});

export default SocialPage;
