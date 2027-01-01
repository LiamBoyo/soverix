// SPDX-License-Identifier: AGPL-3.0-or-later

import {SafeMarkdown} from '@app/features/messaging/components/markdown';
import {MarkdownContext} from '@app/features/messaging/components/markdown/renderers/RendererTypes';
import type {SocialComment, SocialPost} from '@app/features/soverix_social/api/SocialApi';
import {SocialEmojiButton} from '@app/features/soverix_social/components/SocialEmojiButton';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {SocialCommentMenuButton} from '@app/features/soverix_social/components/SocialPostMenu';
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
import {type PostThread, SocialFeed} from '@app/features/soverix_social/state/SocialFeed';
import markupStyles from '@app/features/theme/styles/Markup.module.css';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Spinner} from '@app/features/ui/components/Spinner';
import {useLingui} from '@lingui/react/macro';
import {ArrowBendDownRightIcon} from '@phosphor-icons/react';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import {useRef, useState} from 'react';

const DEFAULT_COMMENT_MAX_LENGTH = 1000;

const CommentInput = observer(
	({
		postId,
		parentId,
		onDone,
		autoFocus,
	}: {
		postId: string;
		parentId: string | null;
		onDone?: () => void;
		autoFocus?: boolean;
	}) => {
		const {i18n} = useLingui();
		const maxLength = SocialFeed.config?.comment_max_length ?? DEFAULT_COMMENT_MAX_LENGTH;
		const [body, setBody] = useState('');
		const [sending, setSending] = useState(false);
		const textareaRef = useRef<HTMLTextAreaElement | null>(null);
		const ban = SocialFeed.me?.posting_ban ?? null;
		const trimmed = body.trim();
		const length = [...trimmed].length;
		const canSend = !sending && length > 0 && length <= maxLength;

		const send = async () => {
			if (!canSend) return;
			setSending(true);
			try {
				await SocialFeed.addComment(postId, trimmed, parentId);
				setBody('');
				onDone?.();
			} catch (error) {
				ToastCommands.error(describeSocialError(i18n, error, {maxLength}));
			} finally {
				setSending(false);
			}
		};

		const placeholder = i18n._(parentId ? S.replyPlaceholder : S.commentPlaceholder);
		if (ban !== null) {
			return (
				<span className={styles.muted} data-flx="soverix-social.comment-input.banned">
					{i18n._(S.postingBannedTitle)}
				</span>
			);
		}
		return (
			<div className={styles.commentInput} data-flx="soverix-social.comment-input.comment-input">
				<textarea
					ref={textareaRef}
					className={styles.textarea}
					value={body}
					rows={1}
					// biome-ignore lint/a11y/noAutofocus: the reply box opens because the user just asked to reply.
					autoFocus={autoFocus}
					placeholder={placeholder}
					aria-label={placeholder}
					onChange={(event) => setBody(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === 'Enter' && !event.shiftKey) {
							event.preventDefault();
							void send();
						}
					}}
					data-flx="soverix-social.comment-input.textarea"
				/>
				{length > maxLength * 0.8 && (
					<span
						className={length > maxLength ? styles.counterOver : styles.counter}
						data-flx="soverix-social.comment-input.counter"
					>
						{length}/{maxLength}
					</span>
				)}
				<SocialEmojiButton
					small
					textareaRef={textareaRef}
					value={body}
					onChange={setBody}
					data-flx="soverix-social.comment-input.social-emoji-button"
				/>
				<Button
					small
					fitContent
					disabled={!canSend}
					submitting={sending}
					onClick={() => void send()}
					data-flx="soverix-social.comment-input.button.send"
				>
					{i18n._(S.send)}
				</Button>
			</div>
		);
	},
);

const CommentRow = observer(
	({post, comment, onReply}: {post: SocialPost; comment: SocialComment; onReply?: () => void}) => {
		const {i18n} = useLingui();

		if (
			comment.state !== 'visible' ||
			comment.author_id === null ||
			comment.body === null ||
			isBlockedByMe(comment.author_id)
		) {
			return (
				<div className={clsx(styles.comment, styles.commentPlaceholder)} data-flx="soverix-social.comment-row.comment">
					<span className={styles.muted} data-flx="soverix-social.comment-row.muted">
						{i18n._(comment.state === 'deleted' ? S.commentDeleted : S.commentUnavailable)}
					</span>
				</div>
			);
		}

		return (
			<div className={styles.comment} data-flx="soverix-social.comment-row.comment--2">
				<SocialProfileLink userId={comment.author_id} data-flx="soverix-social.comment-row.avatar-link">
					<SocialAvatar userId={comment.author_id} size={28} data-flx="soverix-social.comment-row.social-avatar" />
				</SocialProfileLink>
				<div className={styles.commentBody} data-flx="soverix-social.comment-row.comment-body">
					<div className={styles.commentMeta} data-flx="soverix-social.comment-row.comment-meta">
						<SocialProfileLink userId={comment.author_id} data-flx="soverix-social.comment-row.name-link">
							<SocialUserName userId={comment.author_id} data-flx="soverix-social.comment-row.social-user-name" />
						</SocialProfileLink>
						<time
							className={styles.muted}
							dateTime={comment.created_at}
							title={formatAbsolute(i18n.locale, comment.created_at)}
							data-flx="soverix-social.comment-row.time"
						>
							{formatRelative(i18n.locale, comment.created_at)}
						</time>
					</div>
					<div className={markupStyles.markup} data-flx="soverix-social.comment-row.div">
						<SafeMarkdown
							content={comment.body}
							options={{context: MarkdownContext.RESTRICTED_INLINE_REPLY}}
							data-flx="soverix-social.comment-row.safe-markdown"
						/>
					</div>
					<div className={styles.commentActions} data-flx="soverix-social.comment-row.comment-actions">
						{onReply && (
							<button
								type="button"
								className={styles.linkButton}
								onClick={onReply}
								data-flx="soverix-social.comment-row.link-button.on-reply"
							>
								{i18n._(S.reply)}
							</button>
						)}
					</div>
				</div>
				<SocialCommentMenuButton
					post={post}
					comment={comment}
					data-flx="soverix-social.comment-row.social-comment-menu-button"
				/>
			</div>
		);
	},
);

const CommentThreadItem = observer(
	({post, thread, comment}: {post: SocialPost; thread: PostThread; comment: SocialComment}) => {
		const {i18n} = useLingui();
		const [replying, setReplying] = useState(false);
		const extra = thread.extraReplies.get(comment.id);
		// Authors the viewer just blocked in Fluxer, before Social's own snapshot catches up.
		const replies = [...(comment.replies ?? []), ...(extra?.replies ?? [])].filter(
			(reply) => !isBlockedByMe(reply.author_id),
		);
		const hidden = Math.max(0, (comment.reply_count ?? 0) - thread.repliesShown(comment));
		// Replies to placeholders are not possible (the server rejects them too).
		const canReply = post.can_comment && comment.state === 'visible' && !isBlockedByMe(comment.author_id);
		if (isBlockedByMe(comment.author_id) && replies.length === 0 && hidden === 0) return null;

		return (
			<div className={styles.threadItem} data-flx="soverix-social.comment-thread-item.thread-item">
				<CommentRow
					post={post}
					comment={comment}
					onReply={canReply ? () => setReplying((value) => !value) : undefined}
					data-flx="soverix-social.comment-thread-item.comment-row"
				/>
				{(replies.length > 0 || hidden > 0 || replying) && (
					<div className={styles.replies} data-flx="soverix-social.comment-thread-item.replies">
						{replies.map((reply) => (
							<CommentRow
								key={reply.id}
								post={post}
								comment={reply}
								data-flx="soverix-social.comment-thread-item.comment-row--2"
							/>
						))}
						{hidden > 0 && (
							<button
								type="button"
								className={styles.linkButton}
								onClick={() => void thread.loadMoreReplies(comment)}
								disabled={extra?.loading}
								data-flx="soverix-social.comment-thread-item.link-button.load-more-replies"
							>
								<ArrowBendDownRightIcon
									size="1em"
									data-flx="soverix-social.comment-thread-item.arrow-bend-down-right-icon"
								/>
								{i18n._(S.showMoreReplies, {count: hidden})}
							</button>
						)}
						{replying && (
							<CommentInput
								postId={post.id}
								parentId={comment.id}
								autoFocus
								onDone={() => setReplying(false)}
								data-flx="soverix-social.comment-thread-item.comment-input"
							/>
						)}
					</div>
				)}
			</div>
		);
	},
);

export const SocialComments = observer(({post}: {post: SocialPost}) => {
	const {i18n} = useLingui();
	const thread = SocialFeed.thread(post.id);

	return (
		<section className={styles.comments} data-flx="soverix-social.social-comments.comments">
			{thread.loading && !thread.loaded && <Spinner size="small" data-flx="soverix-social.social-comments.spinner" />}
			{thread.error && !thread.loaded && (
				<div className={styles.muted} data-flx="soverix-social.social-comments.muted">
					{i18n._(S.errorGeneric)}{' '}
					<button
						type="button"
						className={styles.linkButton}
						onClick={() => void thread.load()}
						data-flx="soverix-social.social-comments.link-button.load"
					>
						{i18n._(S.retry)}
					</button>
				</div>
			)}
			{thread.comments.map((comment) => (
				<CommentThreadItem
					key={comment.id}
					post={post}
					thread={thread}
					comment={comment}
					data-flx="soverix-social.social-comments.comment-thread-item"
				/>
			))}
			{thread.nextAfter !== null && (
				<button
					type="button"
					className={styles.linkButton}
					onClick={() => void thread.loadMore()}
					disabled={thread.loading}
					data-flx="soverix-social.social-comments.link-button.load-more"
				>
					{i18n._(S.loadMoreComments)}
				</button>
			)}
			{post.can_comment ? (
				<CommentInput postId={post.id} parentId={null} data-flx="soverix-social.social-comments.comment-input" />
			) : (
				<span className={styles.muted} data-flx="soverix-social.social-comments.muted--2">
					{i18n._(S.commentsDisabled)}
				</span>
			)}
		</section>
	);
});
