// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	type CommentPolicy,
	resolveSocialUrl,
	SocialApi,
	type SocialMedia,
} from '@app/features/soverix_social/api/SocialApi';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {describeSocialError, SocialAvatar} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialFeed} from '@app/features/soverix_social/state/SocialFeed';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Spinner} from '@app/features/ui/components/Spinner';
import Users from '@app/features/user/state/Users';
import {useLingui} from '@lingui/react/macro';
import {ImageSquareIcon, XIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useRef, useState} from 'react';

const DEFAULT_POST_MAX_LENGTH = 2000;
const DEFAULT_MAX_MEDIA = 4;
const DEFAULT_ACCEPT = 'image/jpeg,image/png,image/webp,image/avif,image/heif';

function countCharacters(text: string): number {
	let length = 0;
	for (const _ of text) length += 1;
	return length;
}

export const SocialComposer = observer(() => {
	const {i18n} = useLingui();
	const config = SocialFeed.config;
	const maxLength = config?.post_max_length ?? DEFAULT_POST_MAX_LENGTH;
	const maxMedia = config?.max_media_per_post ?? DEFAULT_MAX_MEDIA;
	const [body, setBody] = useState('');
	const [media, setMedia] = useState<Array<SocialMedia>>([]);
	const [uploading, setUploading] = useState(0);
	const [policy, setPolicy] = useState<CommentPolicy>('everyone');
	const [submitting, setSubmitting] = useState(false);
	const fileInput = useRef<HTMLInputElement | null>(null);
	const currentUserId = Users.currentUserId;

	const length = countCharacters(body.trim());
	const tooLong = length > maxLength;
	const canSubmit = !submitting && uploading === 0 && !tooLong && (length > 0 || media.length > 0);

	const pickFiles = async (event: React.ChangeEvent<HTMLInputElement>) => {
		const files = [...(event.target.files ?? [])];
		event.target.value = '';
		const room = maxMedia - media.length - uploading;
		if (files.length > room) {
			ToastCommands.error(i18n._(S.errorTooManyImages, {max: maxMedia}));
		}
		const maxBytes = config?.max_image_bytes;
		for (const file of files.slice(0, Math.max(0, room))) {
			if (maxBytes !== undefined && file.size > maxBytes) {
				ToastCommands.error(i18n._(S.errorImageTooLarge, {size: Math.floor(maxBytes / (1024 * 1024))}));
				continue;
			}
			setUploading((count) => count + 1);
			try {
				const uploaded = await SocialApi.uploadImage(file);
				setMedia((current) => [...current, uploaded]);
			} catch (error) {
				ToastCommands.error(describeSocialError(i18n, error));
			} finally {
				setUploading((count) => count - 1);
			}
		}
	};

	const submit = async () => {
		if (!canSubmit) return;
		setSubmitting(true);
		try {
			await SocialFeed.createPost({body: body.trim(), mediaIds: media.map((item) => item.id), commentPolicy: policy});
			setBody('');
			setMedia([]);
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
			{(media.length > 0 || uploading > 0) && (
				<div className={styles.composerMedia} data-flx="soverix-social.social-composer.composer-media">
					{media.map((item) => (
						<div
							key={item.id}
							className={styles.composerThumb}
							data-flx="soverix-social.social-composer.composer-thumb"
						>
							<img src={resolveSocialUrl(item.url)} alt="" data-flx="soverix-social.social-composer.img" />
							<button
								type="button"
								className={styles.thumbRemove}
								onClick={() => setMedia((current) => current.filter((other) => other.id !== item.id))}
								aria-label={i18n._(S.composerRemoveImage)}
								data-flx="soverix-social.social-composer.thumb-remove.set-media"
							>
								<XIcon weight="bold" data-flx="soverix-social.social-composer.x-icon" />
							</button>
						</div>
					))}
					{Array.from({length: uploading}, (_, index) => (
						<div
							key={`uploading-${index}`}
							className={styles.composerThumb}
							data-flx="soverix-social.social-composer.composer-thumb--2"
						>
							<Spinner size="small" data-flx="soverix-social.social-composer.spinner" />
						</div>
					))}
				</div>
			)}
			<div className={styles.composerFooter} data-flx="soverix-social.social-composer.composer-footer">
				<button
					type="button"
					className={styles.iconButton}
					onClick={() => fileInput.current?.click()}
					disabled={media.length + uploading >= maxMedia}
					aria-label={i18n._(S.composerAddImage)}
					title={i18n._(S.composerAddImage)}
					data-flx="soverix-social.social-composer.icon-button.click"
				>
					<ImageSquareIcon weight="fill" data-flx="soverix-social.social-composer.image-square-icon" />
				</button>
				<input
					ref={fileInput}
					type="file"
					accept={config?.accepted_image_types.join(',') ?? DEFAULT_ACCEPT}
					multiple
					hidden
					onChange={(event) => void pickFiles(event)}
					data-flx="soverix-social.social-composer.input"
				/>
				<label className={styles.policyLabel} data-flx="soverix-social.social-composer.policy-label">
					<span data-flx="soverix-social.social-composer.span">{i18n._(S.composerCommentPolicy)}</span>
					<select
						className={styles.select}
						value={policy}
						onChange={(event) => setPolicy(event.target.value as CommentPolicy)}
						data-flx="soverix-social.social-composer.select"
					>
						<option value="everyone" data-flx="soverix-social.social-composer.option">
							{i18n._(S.policyEveryone)}
						</option>
						<option value="friends" data-flx="soverix-social.social-composer.option--2">
							{i18n._(S.policyFriends)}
						</option>
						<option value="nobody" data-flx="soverix-social.social-composer.option--3">
							{i18n._(S.policyNobody)}
						</option>
					</select>
				</label>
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
