// SPDX-License-Identifier: AGPL-3.0-or-later

import type {CommentPolicy, SocialVisibility} from '@app/features/soverix_social/api/SocialApi';
import {SocialEmojiButton} from '@app/features/soverix_social/components/SocialEmojiButton';
import {
	countCharacters,
	SocialAddImageButton,
	SocialDraftThumbnails,
	useSocialMediaDraft,
} from '@app/features/soverix_social/components/SocialMediaDraft';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {SocialPollEditor, useSocialPollDraft} from '@app/features/soverix_social/components/SocialPollDraft';
import {
	describeBan,
	describeSocialError,
	SocialAvatar,
	SocialCommentPolicySelect,
} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialFeed} from '@app/features/soverix_social/state/SocialFeed';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import Users from '@app/features/user/state/Users';
import {useLingui} from '@lingui/react/macro';
import {ChartBarIcon, ProhibitIcon} from '@phosphor-icons/react';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import {useRef, useState} from 'react';

const DEFAULT_POST_MAX_LENGTH = 2000;

export const SocialComposer = observer(() => {
	const {i18n} = useLingui();
	const maxLength = SocialFeed.config?.post_max_length ?? DEFAULT_POST_MAX_LENGTH;
	const [body, setBody] = useState('');
	const draft = useSocialMediaDraft();
	const [policy, setPolicy] = useState<CommentPolicy>('everyone');
	const [withPoll, setWithPoll] = useState(false);
	// Friends by default, so nothing goes to Everyone by accident.
	const [visibility, setVisibility] = useState<SocialVisibility>('friends');
	const textareaRef = useRef<HTMLTextAreaElement | null>(null);
	const me = SocialFeed.me;
	const canPostPublic = me?.can_post_public === true;
	const [submitting, setSubmitting] = useState(false);
	const currentUserId = Users.currentUserId;

	const length = countCharacters(body.trim());
	const tooLong = length > maxLength;
	const poll = useSocialPollDraft();
	const pollReady = !withPoll || poll.problem(i18n) === null;
	const canSubmit =
		!submitting && draft.uploading === 0 && !tooLong && pollReady && (length > 0 || draft.media.length > 0 || withPoll);

	const submit = async () => {
		if (!canSubmit) return;
		setSubmitting(true);
		try {
			await SocialFeed.createPost({
				visibility: canPostPublic ? visibility : 'friends',
				body: body.trim(),
				mediaIds: draft.media.map((item) => item.id),
				commentPolicy: policy,
				poll: withPoll ? poll.toInput() : null,
			});
			setBody('');
			draft.reset();
			setPolicy('everyone');
			setVisibility('friends');
			setWithPoll(false);
			poll.reset();
		} catch (error) {
			ToastCommands.error(describeSocialError(i18n, error, {maxLength}));
		} finally {
			setSubmitting(false);
		}
	};

	if (me?.posting_ban) {
		return (
			<div className={clsx(styles.card, styles.banBanner)} role="status" data-flx="soverix-social.social-composer.ban">
				<ProhibitIcon className={styles.banIcon} data-flx="soverix-social.social-composer.prohibit-icon" />
				<div className={styles.postMeta} data-flx="soverix-social.social-composer.ban-text">
					<span className={styles.userName} data-flx="soverix-social.social-composer.ban-title">
						{i18n._(S.postingBannedTitle)}
					</span>
					<span className={styles.muted} data-flx="soverix-social.social-composer.ban-details">
						{describeBan(i18n, me.posting_ban)}
					</span>
				</div>
			</div>
		);
	}

	return (
		<div className={styles.card} data-flx="soverix-social.social-composer.card">
			<div className={styles.composerRow} data-flx="soverix-social.social-composer.composer-row">
				{currentUserId && (
					<SocialAvatar userId={currentUserId} size={40} data-flx="soverix-social.social-composer.social-avatar" />
				)}
				<textarea
					ref={textareaRef}
					className={styles.textarea}
					value={body}
					onChange={(event) => setBody(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
							event.preventDefault();
							void submit();
						}
					}}
					placeholder={i18n._(S.composerPlaceholder)}
					aria-label={i18n._(S.composerPlaceholder)}
					rows={3}
					data-flx="soverix-social.social-composer.textarea"
				/>
			</div>
			<SocialDraftThumbnails draft={draft} data-flx="soverix-social.social-composer.social-draft-thumbnails" />
			{withPoll && <SocialPollEditor draft={poll} data-flx="soverix-social.social-composer.social-poll-editor" />}
			<div className={styles.composerFooter} data-flx="soverix-social.social-composer.composer-footer">
				<SocialAddImageButton draft={draft} data-flx="soverix-social.social-composer.social-add-image-button" />
				<SocialEmojiButton
					textareaRef={textareaRef}
					value={body}
					onChange={setBody}
					data-flx="soverix-social.social-composer.social-emoji-button"
				/>
				<button
					type="button"
					className={clsx(styles.iconButton, withPoll && styles.iconButtonActive)}
					onClick={() => setWithPoll((value) => !value)}
					aria-pressed={withPoll}
					aria-label={i18n._(withPoll ? S.composerRemovePoll : S.composerAddPoll)}
					title={i18n._(withPoll ? S.composerRemovePoll : S.composerAddPoll)}
					data-flx="soverix-social.social-composer.icon-button.toggle-poll"
				>
					<ChartBarIcon size={20} data-flx="soverix-social.social-composer.chart-bar-icon" />
				</button>
				<SocialCommentPolicySelect
					value={policy}
					onChange={setPolicy}
					data-flx="soverix-social.social-composer.social-comment-policy-select"
				/>
				{canPostPublic ? (
					<label className={styles.policyLabel} data-flx="soverix-social.social-composer.visibility">
						<span data-flx="soverix-social.social-composer.visibility-label">{i18n._(S.composerVisibility)}</span>
						<select
							className={styles.select}
							value={visibility}
							onChange={(event) => setVisibility(event.target.value as SocialVisibility)}
							data-flx="soverix-social.social-composer.select.visibility"
						>
							<option value="friends" data-flx="soverix-social.social-composer.option.friends">
								{i18n._(S.visibilityFriends)}
							</option>
							<option value="public" data-flx="soverix-social.social-composer.option.public">
								{i18n._(S.visibilityPublic)}
							</option>
						</select>
					</label>
				) : (
					<span className={styles.audience} data-flx="soverix-social.social-composer.audience">
						{i18n._(S.composerAudience)}
					</span>
				)}
				<span
					className={tooLong ? styles.counterOver : styles.counter}
					aria-live="polite"
					data-flx="soverix-social.social-composer.counter"
				>
					{length}/{maxLength}
				</span>
				<Button
					small
					fitContent
					disabled={!canSubmit}
					submitting={submitting}
					onClick={() => void submit()}
					data-flx="soverix-social.social-composer.button.submit"
				>
					{i18n._(S.composerPost)}
				</Button>
			</div>
		</div>
	);
});
