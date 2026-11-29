// SPDX-License-Identifier: AGPL-3.0-or-later

import type {CommentPolicy, SocialPost} from '@app/features/soverix_social/api/SocialApi';
import {SocialEmojiButton} from '@app/features/soverix_social/components/SocialEmojiButton';
import {
	countCharacters,
	SocialAddImageButton,
	SocialDraftThumbnails,
	useSocialMediaDraft,
} from '@app/features/soverix_social/components/SocialMediaDraft';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {SocialPollEditor, useSocialPollDraft} from '@app/features/soverix_social/components/SocialPollDraft';
import {describeSocialError, SocialCommentPolicySelect} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialFeed} from '@app/features/soverix_social/state/SocialFeed';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import {useRef, useState} from 'react';

const DEFAULT_POST_MAX_LENGTH = 2000;

/**
 * Inline editor of the author's own post. Saving sends the whole new state; the service keeps the
 * replaced version in the history and leaves likes and comments alone.
 */
export const SocialPostEditor = observer(({post, onDone}: {post: SocialPost; onDone: () => void}) => {
	const {i18n} = useLingui();
	const maxLength = SocialFeed.config?.post_max_length ?? DEFAULT_POST_MAX_LENGTH;
	const [body, setBody] = useState(post.body);
	const draft = useSocialMediaDraft(post.media);
	const [policy, setPolicy] = useState<CommentPolicy>(post.comment_policy);
	const [saving, setSaving] = useState(false);
	const textareaRef = useRef<HTMLTextAreaElement | null>(null);
	// The options only change before the first vote; afterwards the poll is shown read-only.
	const editablePoll = post.poll?.can_edit ? post.poll : null;
	const poll = useSocialPollDraft(editablePoll);
	const pollReady = editablePoll === null || poll.problem(i18n) === null;

	const length = countCharacters(body.trim());
	const tooLong = length > maxLength;
	const canSave =
		!saving &&
		draft.uploading === 0 &&
		!tooLong &&
		pollReady &&
		(length > 0 || draft.media.length > 0 || Boolean(post.poll));

	const save = async () => {
		if (!canSave) return;
		setSaving(true);
		try {
			await SocialFeed.editPost(post.id, {
				body: body.trim(),
				media_ids: draft.media.map((item) => item.id),
				comment_policy: policy,
				...(editablePoll !== null && poll.changed() ? {poll: poll.toInput()} : {}),
			});
			onDone();
		} catch (error) {
			ToastCommands.error(describeSocialError(i18n, error, {maxLength}));
		} finally {
			setSaving(false);
		}
	};

	return (
		<div className={styles.editor} data-flx="soverix-social.social-post-editor.editor">
			<textarea
				ref={textareaRef}
				className={styles.textarea}
				value={body}
				onChange={(event) => setBody(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
						event.preventDefault();
						void save();
					} else if (event.key === 'Escape') {
						event.preventDefault();
						event.stopPropagation();
						onDone();
					}
				}}
				aria-label={i18n._(S.editPost)}
				rows={3}
				// biome-ignore lint/a11y/noAutofocus: the user just asked to edit this post
				autoFocus
				data-flx="soverix-social.social-post-editor.textarea"
			/>
			<SocialDraftThumbnails draft={draft} data-flx="soverix-social.social-post-editor.social-draft-thumbnails" />
			{editablePoll !== null && (
				<SocialPollEditor draft={poll} data-flx="soverix-social.social-post-editor.social-poll-editor" />
			)}
			{post.poll && editablePoll === null && (
				<span className={styles.muted} data-flx="soverix-social.social-post-editor.poll-locked">
					{i18n._(post.poll.closed ? S.errorPollClosed : S.pollLocked)}
				</span>
			)}
			<div className={styles.editorFooter} data-flx="soverix-social.social-post-editor.editor-footer">
				<SocialAddImageButton draft={draft} data-flx="soverix-social.social-post-editor.social-add-image-button" />
				<SocialEmojiButton
					textareaRef={textareaRef}
					value={body}
					onChange={setBody}
					data-flx="soverix-social.social-post-editor.social-emoji-button"
				/>
				<SocialCommentPolicySelect
					value={policy}
					onChange={setPolicy}
					data-flx="soverix-social.social-post-editor.social-comment-policy-select"
				/>
				<span
					className={tooLong ? styles.counterOver : styles.counter}
					aria-live="polite"
					data-flx="soverix-social.social-post-editor.counter"
				>
					{length}/{maxLength}
				</span>
				<Button
					small
					fitContent
					variant="secondary"
					disabled={saving}
					onClick={onDone}
					data-flx="soverix-social.social-post-editor.button.cancel"
				>
					{i18n._(S.cancel)}
				</Button>
				<Button
					small
					fitContent
					disabled={!canSave}
					submitting={saving}
					onClick={() => void save()}
					data-flx="soverix-social.social-post-editor.button.save"
				>
					{i18n._(S.save)}
				</Button>
			</div>
		</div>
	);
});
