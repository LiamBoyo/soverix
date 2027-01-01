// SPDX-License-Identifier: AGPL-3.0-or-later

import {resolveSocialUrl, SocialApi, type SocialMedia} from '@app/features/soverix_social/api/SocialApi';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {describeSocialError} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialFeed} from '@app/features/soverix_social/state/SocialFeed';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Spinner} from '@app/features/ui/components/Spinner';
import {useLingui} from '@lingui/react/macro';
import {ImageSquareIcon, XIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useRef, useState} from 'react';

const DEFAULT_MAX_MEDIA = 4;
const DEFAULT_ACCEPT = 'image/jpeg,image/png,image/webp';

export interface SocialMediaDraft {
	readonly media: ReadonlyArray<SocialMedia>;
	readonly uploading: number;
	readonly maxMedia: number;
	readonly fileInput: React.RefObject<HTMLInputElement | null>;
	pickFiles(event: React.ChangeEvent<HTMLInputElement>): Promise<void>;
	remove(mediaId: string): void;
	reset(media?: ReadonlyArray<SocialMedia>): void;
}

/** Images of a post being written or edited: uploads them one by one and keeps their order. */
export function useSocialMediaDraft(initial: ReadonlyArray<SocialMedia> = []): SocialMediaDraft {
	const {i18n} = useLingui();
	const config = SocialFeed.config;
	const maxMedia = config?.max_media_per_post ?? DEFAULT_MAX_MEDIA;
	const [media, setMedia] = useState<ReadonlyArray<SocialMedia>>(initial);
	const [uploading, setUploading] = useState(0);
	const fileInput = useRef<HTMLInputElement | null>(null);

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

	return {
		media,
		uploading,
		maxMedia,
		fileInput,
		pickFiles,
		remove: (mediaId) => setMedia((current) => current.filter((item) => item.id !== mediaId)),
		reset: (next = []) => setMedia(next),
	};
}

export const SocialDraftThumbnails = observer(({draft}: {draft: SocialMediaDraft}) => {
	const {i18n} = useLingui();
	if (draft.media.length === 0 && draft.uploading === 0) return null;
	return (
		<div className={styles.composerMedia} data-flx="soverix-social.social-draft-thumbnails.composer-media">
			{draft.media.map((item) => (
				<div key={item.id} className={styles.composerThumb} data-flx="soverix-social.social-draft-thumbnails.thumb">
					<img src={resolveSocialUrl(item.url)} alt="" data-flx="soverix-social.social-draft-thumbnails.img" />
					<button
						type="button"
						className={styles.thumbRemove}
						onClick={() => draft.remove(item.id)}
						aria-label={i18n._(S.composerRemoveImage)}
						data-flx="soverix-social.social-draft-thumbnails.thumb-remove"
					>
						<XIcon size="1em" weight="bold" data-flx="soverix-social.social-draft-thumbnails.x-icon" />
					</button>
				</div>
			))}
			{Array.from({length: draft.uploading}, (_, index) => (
				<div
					key={`uploading-${index}`}
					className={styles.composerThumb}
					data-flx="soverix-social.social-draft-thumbnails.thumb-uploading"
				>
					<Spinner size="small" data-flx="soverix-social.social-draft-thumbnails.spinner" />
				</div>
			))}
		</div>
	);
});

export const SocialAddImageButton = observer(({draft}: {draft: SocialMediaDraft}) => {
	const {i18n} = useLingui();
	const accepted = SocialFeed.config?.accepted_image_types;
	return (
		<>
			<button
				type="button"
				className={styles.iconButton}
				onClick={() => draft.fileInput.current?.click()}
				disabled={draft.media.length + draft.uploading >= draft.maxMedia}
				aria-label={i18n._(S.composerAddImage)}
				title={i18n._(S.composerAddImage)}
				data-flx="soverix-social.social-add-image-button.icon-button"
			>
				<ImageSquareIcon size={20} weight="fill" data-flx="soverix-social.social-add-image-button.image-square-icon" />
			</button>
			<input
				ref={draft.fileInput}
				type="file"
				accept={accepted?.join(',') ?? DEFAULT_ACCEPT}
				multiple
				hidden
				onChange={(event) => void draft.pickFiles(event)}
				data-flx="soverix-social.social-add-image-button.input"
			/>
		</>
	);
});

export function countCharacters(text: string): number {
	let length = 0;
	for (const _ of text) length += 1;
	return length;
}
