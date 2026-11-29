// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import {SafeMarkdown} from '@app/features/messaging/components/markdown';
import {MarkdownContext} from '@app/features/messaging/components/markdown/renderers/RendererTypes';
import {SocialApi, type SocialPost} from '@app/features/soverix_social/api/SocialApi';
import {SocialComments} from '@app/features/soverix_social/components/SocialComments';
import {SocialMediaGrid} from '@app/features/soverix_social/components/SocialMediaGrid';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {SocialPostEditor} from '@app/features/soverix_social/components/SocialPostEditor';
import {SocialPostHistoryModal} from '@app/features/soverix_social/components/SocialPostHistoryModal';
import {
	describeSocialError,
	formatAbsolute,
	formatRelative,
	SocialAvatar,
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
import {ChatCircleIcon, HeartIcon, PencilSimpleIcon, TrashIcon} from '@phosphor-icons/react';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import {useEffect, useState} from 'react';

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
			{users?.map((userId) => (
				<div key={userId} className={styles.likerRow} data-flx="soverix-social.social-likers.liker-row">
					<SocialAvatar userId={userId} size={24} data-flx="soverix-social.social-likers.social-avatar" />
					<SocialUserName userId={userId} data-flx="soverix-social.social-likers.social-user-name" />
				</div>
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

	const confirmDelete = () => {
		ModalCommands.push(
			modal(() => (
				<ConfirmModal
					title={i18n._(S.deletePostTitle)}
					description={i18n._(S.deletePostBody)}
					primaryText={i18n._(S.delete)}
					primaryVariant="danger"
					onPrimary={async () => {
						try {
							await SocialFeed.deletePost(post.id);
						} catch (error) {
							ToastCommands.error(describeSocialError(i18n, error));
						}
					}}
					data-flx="soverix-social.social-post-card.confirm-delete.confirm-modal"
				/>
			)),
		);
	};

	return (
		<article className={styles.card} data-flx="soverix-social.social-post-card.card">
			<header className={styles.postHeader} data-flx="soverix-social.social-post-card.post-header">
				<SocialAvatar userId={post.author_id} size={40} data-flx="soverix-social.social-post-card.social-avatar" />
				<div className={styles.postMeta} data-flx="soverix-social.social-post-card.post-meta">
					<SocialUserName userId={post.author_id} data-flx="soverix-social.social-post-card.social-user-name" />
					<time
						className={styles.muted}
						dateTime={post.created_at}
						title={formatAbsolute(i18n.locale, post.created_at)}
						data-flx="soverix-social.social-post-card.time"
					>
						{formatRelative(i18n.locale, post.created_at)}
					</time>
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
				{post.can_edit && !editing && (
					<button
						type="button"
						className={styles.iconButton}
						onClick={() => setEditing(true)}
						aria-label={i18n._(S.editPost)}
						title={i18n._(S.editPost)}
						data-flx="soverix-social.social-post-card.icon-button.edit"
					>
						<PencilSimpleIcon data-flx="soverix-social.social-post-card.pencil-simple-icon" />
					</button>
				)}
				{post.can_delete && (
					<button
						type="button"
						className={styles.iconButton}
						onClick={confirmDelete}
						aria-label={i18n._(S.deletePost)}
						title={i18n._(S.deletePost)}
						data-flx="soverix-social.social-post-card.icon-button.confirm-delete"
					>
						<TrashIcon data-flx="soverix-social.social-post-card.trash-icon" />
					</button>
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
					<ChatCircleIcon data-flx="soverix-social.social-post-card.chat-circle-icon" />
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
