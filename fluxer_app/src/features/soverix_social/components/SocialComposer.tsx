// SPDX-License-Identifier: AGPL-3.0-or-later

import type {CommentPolicy} from '@app/features/soverix_social/api/SocialApi';
import {
	countCharacters,
	SocialAddImageButton,
	SocialDraftThumbnails,
	useSocialMediaDraft,
} from '@app/features/soverix_social/components/SocialMediaDraft';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {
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
import {observer} from 'mobx-react-lite';
import {useState} from 'react';

const DEFAULT_POST_MAX_LENGTH = 2000;

export const SocialComposer = observer(() => {
	const {i18n} = useLingui();
	const maxLength = SocialFeed.config?.post_max_length ?? DEFAULT_POST_MAX_LENGTH;
	const [body, setBody] = useState('');
	const draft = useSocialMediaDraft();
	const [policy, setPolicy] = useState<CommentPolicy>('everyone');
	const [submitting, setSubmitting] = useState(false);
	const currentUserId = Users.currentUserId;

	const length = countCharacters(body.trim());
	const tooLong = length > maxLength;
	const canSubmit = !submitting && draft.uploading === 0 && !tooLong && (length > 0 || draft.media.length > 0);

	const submit = async () => {
		if (!canSubmit) return;
		setSubmitting(true);
		try {
			await SocialFeed.createPost({
				body: body.trim(),
				mediaIds: draft.media.map((item) => item.id),
				commentPolicy: policy,
			});
			setBody('');
			draft.reset();
			setPolicy('everyone');
		} catch (error) {
			ToastCommands.error(describeSocialError(i18n, error, {maxLength}));
		} finally {
			setSubmitting(false);
		}
	};

	return (
		<div className={styles.card} data-flx="soverix-social.social-composer.card">
			<div className={styles.composerRow} data-flx="soverix-social.social-composer.composer-row">
				{currentUserId && (
					<SocialAvatar userId={currentUserId} size={40} data-flx="soverix-social.social-composer.social-avatar" />
				)}
				<textarea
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
			<div className={styles.composerFooter} data-flx="soverix-social.social-composer.composer-footer">
				<SocialAddImageButton draft={draft} data-flx="soverix-social.social-composer.social-add-image-button" />
				<SocialCommentPolicySelect
					value={policy}
					onChange={setPolicy}
					data-flx="soverix-social.social-composer.social-comment-policy-select"
				/>
				<span className={styles.audience} data-flx="soverix-social.social-composer.audience">
					{i18n._(S.composerAudience)}
				</span>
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
