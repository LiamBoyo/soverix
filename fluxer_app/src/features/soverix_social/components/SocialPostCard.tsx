// SPDX-License-Identifier: AGPL-3.0-or-later

import {SafeMarkdown} from '@app/features/messaging/components/markdown';
import {MarkdownContext} from '@app/features/messaging/components/markdown/renderers/RendererTypes';
import {SocialApi, type SocialPost} from '@app/features/soverix_social/api/SocialApi';
import {SocialComments} from '@app/features/soverix_social/components/SocialComments';
import {SocialMediaGrid} from '@app/features/soverix_social/components/SocialMediaGrid';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {SocialPoll} from '@app/features/soverix_social/components/SocialPoll';
import {SocialPostEditor} from '@app/features/soverix_social/components/SocialPostEditor';
import {SocialPostHistoryModal} from '@app/features/soverix_social/components/SocialPostHistoryModal';
import {SocialPostMenuButton} from '@app/features/soverix_social/components/SocialPostMenu';
import {
	describeSocialError,
	formatAbsolute,
	formatRelative,
	isBlockedByMe,
	SocialAvatar,
	SocialProfileLink,
	SocialUserName,
} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialFeed} from '@app/features/soverix_social/state/SocialFeed';
import {SocialUsers} from '@app/features/soverix_social/state/SocialUsers';
import markupStyles from '@app/features/theme/styles/Markup.module.css';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {useLingui} from '@lingui/react/macro';
import {ChatCircleIcon, GlobeHemisphereWestIcon, HeartIcon} from '@phosphor-icons/react';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import {useCallback, useEffect, useState} from 'react';

const SocialLikers = observer(({postId, onClose}: {postId: string; onClose: () => void}) => {
	const {i18n} = useLingui();
	const [users, setUsers] = useState<Array<string> | null>(null);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		let cancelled = false;
		SocialApi.likers(postId)
			.then((result) => {
				if (cancelled) return;
				const ids = result.users.map((entry) => entry.user_id);
				SocialUsers.ensure(ids);
				setUsers(ids);
			})
			.catch(() => {
				if (!cancelled) setFailed(true);
			});
		return () => {
			cancelled = true;
		};
	}, [postId]);
	return (
		<div className={styles.likers} data-flx="soverix-social.social-likers.likers">
			<div className={styles.likersHeader} data-flx="soverix-social.social-likers.likers-header">
				<span data-flx="soverix-social.social-likers.span">{i18n._(S.likedBy)}</span>
				<button
					type="button"
					className={styles.linkButton}
					onClick={onClose}
					data-flx="soverix-social.social-likers.link-button.close"
				>
					×
				</button>
			</div>
			{failed && (
				<span className={styles.muted} data-flx="soverix-social.social-post-card.social-likers.muted">
					{i18n._(S.errorGeneric)}
				</span>
			)}
			{users
				?.filter((userId) => !isBlockedByMe(userId))
				.map((userId) => (
					<SocialProfileLink
						key={userId}
						userId={userId}
						className={styles.likerRow}
						data-flx="soverix-social.social-likers.liker-row"
					>
						<SocialAvatar userId={userId} size={24} data-flx="soverix-social.social-likers.social-avatar" />
						<SocialUserName userId={userId} data-flx="soverix-social.social-likers.social-user-name" />
					</SocialProfileLink>
				))}
		</div>
	);
});

export const SocialPostCard = observer(({post}: {post: SocialPost}) => {
	const {i18n} = useLingui();
	const [showLikers, setShowLikers] = useState(false);
	const [editing, setEditing] = useState(false);
	const threadOpen = SocialFeed.openThreads.has(post.id);

	const toggleLike = () => {
		SocialFeed.toggleLike(post).catch((error: unknown) => ToastCommands.error(describeSocialError(i18n, error)));
	};

	const openHistory = () => {
		ModalCommands.push(
			modal(() => (
				<SocialPostHistoryModal postId={post.id} data-flx="soverix-social.social-post-card.social-post-history-modal" />
			)),
		);
	};

	const startEditing = useCallback(() => setEditing(true), []);

	return (
		<article className={styles.card} data-flx="soverix-social.social-post-card.card">
			<header className={styles.postHeader} data-flx="soverix-social.social-post-card.post-header">
				<SocialProfileLink userId={post.author_id} data-flx="soverix-social.social-post-card.avatar-link">
					<SocialAvatar userId={post.author_id} size={40} data-flx="soverix-social.social-post-card.social-avatar" />
				</SocialProfileLink>
				<div className={styles.postMeta} data-flx="soverix-social.social-post-card.post-meta">
					<SocialProfileLink userId={post.author_id} data-flx="soverix-social.social-post-card.name-link">
						<SocialUserName userId={post.author_id} data-flx="soverix-social.social-post-card.social-user-name" />
					</SocialProfileLink>
					<div className={styles.postMetaLine} data-flx="soverix-social.social-post-card.post-meta-line">
						<time
							className={styles.muted}
							dateTime={post.created_at}
							title={formatAbsolute(i18n.locale, post.created_at)}
							data-flx="soverix-social.social-post-card.time"
						>
							{formatRelative(i18n.locale, post.created_at)}
						</time>
						{post.visibility === 'public' && (
							<GlobeHemisphereWestIcon
								className={styles.publicIcon}
								aria-label={i18n._(S.postPublic)}
								data-flx="soverix-social.social-post-card.globe-icon"
							/>
						)}
						{post.edited_at !== null && (
							<button
								type="button"
								className={clsx(styles.linkButton, styles.editedLabel)}
								onClick={openHistory}
								title={i18n._(S.editedAt, {date: formatAbsolute(i18n.locale, post.edited_at)})}
								data-flx="soverix-social.social-post-card.link-button.open-history"
							>
								{i18n._(S.edited)}
							</button>
						)}
					</div>
				</div>
				{!editing && (
					<SocialPostMenuButton
						post={post}
						onEdit={startEditing}
						data-flx="soverix-social.social-post-card.social-post-menu-button"
					/>
				)}
			</header>
			{editing ? (
				<SocialPostEditor
					post={post}
					onDone={() => setEditing(false)}
					data-flx="soverix-social.social-post-card.social-post-editor"
				/>
			) : (
				<>
					{post.body.length > 0 && (
						<div
							className={clsx(markupStyles.markup, styles.postBody)}
							data-flx="soverix-social.social-post-card.post-body"
						>
							<SafeMarkdown
								content={post.body}
								options={{context: MarkdownContext.STANDARD_WITHOUT_JUMBO}}
								data-flx="soverix-social.social-post-card.safe-markdown"
							/>
						</div>
					)}
					<SocialMediaGrid media={post.media} data-flx="soverix-social.social-post-card.social-media-grid" />
					{post.poll && (
						<SocialPoll post={post} poll={post.poll} data-flx="soverix-social.social-post-card.social-poll" />
					)}
				</>
			)}
			<footer className={styles.postActions} data-flx="soverix-social.social-post-card.post-actions">
				<button
					type="button"
					className={clsx(styles.actionButton, post.liked_by_me && styles.actionButtonActive)}
					onClick={toggleLike}
					aria-pressed={post.liked_by_me}
					aria-label={i18n._(post.liked_by_me ? S.unlike : S.like)}
					data-flx="soverix-social.social-post-card.action-button.toggle-like"
				>
					<HeartIcon
						size="1em"
						weight={post.liked_by_me ? 'fill' : 'regular'}
						data-flx="soverix-social.social-post-card.heart-icon"
					/>
				</button>
				<button
					type="button"
					className={styles.linkButton}
					onClick={() => setShowLikers((value) => !value)}
					disabled={post.like_count === 0}
					data-flx="soverix-social.social-post-card.link-button.set-show-likers"
				>
					{i18n._(S.likeCount, {count: post.like_count})}
				</button>
				<button
					type="button"
					className={clsx(styles.actionButton, threadOpen && styles.actionButtonActive)}
					onClick={() => SocialFeed.toggleThread(post.id)}
					aria-expanded={threadOpen}
					data-flx="soverix-social.social-post-card.action-button.toggle-thread"
				>
					<ChatCircleIcon size="1em" data-flx="soverix-social.social-post-card.chat-circle-icon" />
					<span data-flx="soverix-social.social-post-card.span">
						{i18n._(S.commentCount, {count: post.comment_count})}
					</span>
				</button>
			</footer>
			{showLikers && post.like_count > 0 && (
				<SocialLikers
					postId={post.id}
					onClose={() => setShowLikers(false)}
					data-flx="soverix-social.social-post-card.social-likers"
				/>
			)}
			{threadOpen && <SocialComments post={post} data-flx="soverix-social.social-post-card.social-comments" />}
		</article>
	);
});
