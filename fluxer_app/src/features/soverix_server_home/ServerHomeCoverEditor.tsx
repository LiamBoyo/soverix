// SPDX-License-Identifier: AGPL-3.0-or-later

import {showAnimatedAvifUnsupportedModal} from '@app/features/expressions/utils/AnimatedAvifModalUtils';
import {inspectImageFile} from '@app/features/expressions/utils/AnimatedImageUtils';
import {ImageCropModal} from '@app/features/messaging/components/modals/ImageCropModal';
import {openFilePicker} from '@app/features/messaging/utils/FilePickerUtils';
import {formatFileSize} from '@app/features/messaging/utils/FileUtils';
import {readBlobAsDataUrl} from '@app/features/platform/utils/BlobDataUrl';
import {canDecodeAnimatedAvif} from '@app/features/platform/utils/ImageDecoderInterop';
import automationStyles from '@app/features/soverix_automation/Automation.module.css';
import styles from '@app/features/soverix_server_home/ServerHome.module.css';
import {ServerHomeApi, serverHomeErrorText} from '@app/features/soverix_server_home/ServerHomeApi';
import {serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {getFormattingLocale} from '@app/features/user/utils/LocaleUtils';
import {
	SOVERIX_HOME_COVER_ASPECT,
	SOVERIX_HOME_COVER_FORMATS,
	SOVERIX_HOME_COVER_HEIGHT,
	SOVERIX_HOME_COVER_MAX_BYTES,
	SOVERIX_HOME_COVER_MIN_WIDTH,
	SOVERIX_HOME_COVER_PHONE_ASPECT,
	SOVERIX_HOME_COVER_WIDTH,
} from '@fluxer/constants/src/SoverixServerHomeConstants';
import type {SoverixHomeSettingsResponse} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';
import {i18n} from '@lingui/core';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useState} from 'react';

const ACCEPT = 'image/png,image/apng,image/jpeg,image/webp,image/avif,.png,.apng,.jpg,.jpeg,.webp,.avif';
/** How much of the width phones show, from the middle. */
const PHONE_SHARE = SOVERIX_HOME_COVER_PHONE_ASPECT / SOVERIX_HOME_COVER_ASPECT;

async function readImageSize(url: string): Promise<{width: number; height: number} | null> {
	const image = new Image();
	image.src = url;
	try {
		await image.decode();
	} catch {
		return null;
	}
	return {width: image.naturalWidth, height: image.naturalHeight};
}

/** Whether a 4:1 part of the image is wide enough. */
const isLargeEnough = ({width, height}: {width: number; height: number}) =>
	Math.min(width, height * SOVERIX_HOME_COVER_ASPECT) >= SOVERIX_HOME_COVER_MIN_WIDTH;

const hasCoverShape = ({width, height}: {width: number; height: number}) =>
	Math.abs(width / height / SOVERIX_HOME_COVER_ASPECT - 1) <= 0.01;

const PhoneCrop: React.FC = observer(() => (
	<div className={styles.phoneCrop} data-flx="soverix-server-home.phone-crop.frame">
		<div
			className={styles.phoneCropArea}
			style={{width: `${PHONE_SHARE * 100}%`}}
			data-flx="soverix-server-home.phone-crop.area"
		>
			<span className={styles.phoneCropLabel} data-flx="soverix-server-home.phone-crop.label">
				{serverHomeText('cropPhone')}
			</span>
		</div>
	</div>
));

interface BannerEditorProps {
	/** What the image is for. */
	hint: string;
	hasImage: boolean;
	disabled: boolean;
	upload: (dataUrl: string) => Promise<void>;
	remove: () => Promise<void>;
	errorText: (error: unknown) => string;
}

/** Uploads and removes a 4:1 image of a community. Unlike the rest of the settings, this does not wait for saving. */
export const BannerEditor: React.FC<BannerEditorProps> = observer(
	({hint, hasImage, disabled, upload: uploadImage, remove, errorText}) => {
		useLingui();
		const [busy, setBusy] = useState(false);
		const [error, setError] = useState<string | null>(null);
		const run = async (done: 'coverUploaded' | 'coverRemoved', request: () => Promise<void>) => {
			setBusy(true);
			setError(null);
			try {
				await request();
				ToastCommands.createToast({type: 'success', children: serverHomeText(done)});
			} catch (failure) {
				setError(errorText(failure));
			} finally {
				setBusy(false);
			}
		};
		const upload = (image: Blob) => run('coverUploaded', async () => uploadImage(await readBlobAsDataUrl(image)));
		const openCrop = async (file: File) => {
			const {format, animated} = await inspectImageFile(file);
			const animatedAvif = animated && format === 'avif';
			if (animatedAvif && !(await canDecodeAnimatedAvif())) {
				showAnimatedAvifUnsupportedModal({i18n});
				return;
			}
			const usable = file.size <= SOVERIX_HOME_COVER_MAX_BYTES && SOVERIX_HOME_COVER_FORMATS.includes(format);
			const url = usable ? await readBlobAsDataUrl(file) : null;
			const size = url && (await readImageSize(url));
			if (!url || !size || !isLargeEnough(size)) {
				setError(serverHomeText('errorCover'));
				return;
			}
			ModalCommands.push(
				modal(() => (
					<ImageCropModal
						imageUrl={url}
						title={serverHomeText('cropTitle')}
						description={serverHomeText('cropText')}
						saveButtonLabel={serverHomeText('cropSave')}
						errorMessage={serverHomeText('errorGeneric')}
						aspectRatio={SOVERIX_HOME_COVER_ASPECT}
						maxWidth={SOVERIX_HOME_COVER_WIDTH}
						maxHeight={SOVERIX_HOME_COVER_HEIGHT}
						minCropWidth={SOVERIX_HOME_COVER_MIN_WIDTH}
						sizeLimitBytes={SOVERIX_HOME_COVER_MAX_BYTES}
						cropOverlay={<PhoneCrop data-flx="soverix-server-home.server-home-cover-editor.phone-crop" />}
						canSkipOriginal={hasCoverShape}
						onSkip={animatedAvif ? undefined : () => void upload(file)}
						onCropComplete={(cropped) => void upload(cropped)}
						data-flx="soverix-server-home.server-home-cover-editor.crop-modal"
					/>
				)),
			);
		};
		const pick = async () => {
			const [file] = await openFilePicker({accept: ACCEPT});
			if (!file) return;
			setBusy(true);
			setError(null);
			try {
				await openCrop(file);
			} catch {
				setError(serverHomeText('errorCover'));
			} finally {
				setBusy(false);
			}
		};
		return (
			<div className={styles.coverEditor} data-flx="soverix-server-home.server-home-cover-editor.editor">
				<p className={styles.muted} data-flx="soverix-server-home.server-home-cover-editor.hint">
					{hint}{' '}
					{serverHomeText('coverSize', {
						size: `${SOVERIX_HOME_COVER_WIDTH} × ${SOVERIX_HOME_COVER_HEIGHT}`,
						minWidth: SOVERIX_HOME_COVER_MIN_WIDTH,
						maxSize: formatFileSize(getFormattingLocale(), SOVERIX_HOME_COVER_MAX_BYTES, 'short'),
					})}{' '}
					{serverHomeText('coverImmediate')}
				</p>
				<div className={styles.coverButtons} data-flx="soverix-server-home.server-home-cover-editor.buttons">
					<Button
						variant="secondary"
						small
						fitContent
						onClick={() => void pick()}
						disabled={disabled}
						submitting={busy}
						data-flx="soverix-server-home.server-home-cover-editor.upload"
					>
						{serverHomeText(hasImage ? 'coverReplace' : 'coverUpload')}
					</Button>
					{hasImage && (
						<Button
							variant="secondary"
							small
							fitContent
							onClick={() => void run('coverRemoved', remove)}
							disabled={disabled || busy}
							data-flx="soverix-server-home.server-home-cover-editor.remove"
						>
							{serverHomeText('coverRemove')}
						</Button>
					)}
				</div>
				{error && (
					<div
						className={automationStyles.error}
						role="alert"
						data-flx="soverix-server-home.server-home-cover-editor.error"
					>
						{error}
					</div>
				)}
			</div>
		);
	},
);

interface ServerHomeCoverEditorProps {
	guildId: string;
	hasCover: boolean;
	disabled: boolean;
	onChanged: (settings: SoverixHomeSettingsResponse) => void;
}

export const ServerHomeCoverEditor: React.FC<ServerHomeCoverEditorProps> = ({
	guildId,
	hasCover,
	disabled,
	onChanged,
}) => (
	<BannerEditor
		hint={serverHomeText('coverHint')}
		hasImage={hasCover}
		disabled={disabled}
		upload={async (dataUrl) => onChanged(await ServerHomeApi.uploadCover(guildId, dataUrl))}
		remove={async () => onChanged(await ServerHomeApi.removeCover(guildId))}
		errorText={serverHomeErrorText}
		data-flx="soverix-server-home.server-home-cover-editor.banner-editor"
	/>
);
