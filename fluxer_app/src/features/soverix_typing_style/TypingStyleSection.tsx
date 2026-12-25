// SPDX-License-Identifier: AGPL-3.0-or-later

import Accessibility from '@app/features/accessibility/state/Accessibility';
import {SettingsSection} from '@app/features/app/components/dialogs/shared/SettingsSection';
import {Typing} from '@app/features/channel/components/ChannelTyping';
import type {FlatEmoji} from '@app/features/emoji/types/EmojiTypes';
import {ExpressionPickerPopout} from '@app/features/expressions/components/popouts/ExpressionPickerPopout';
import {getEmojiURL as getUnicodeEmojiURL} from '@app/features/expressions/utils/EmojiUtils';
import {getSkinTonedSurrogate} from '@app/features/expressions/utils/SkinToneUtils';
import styles from '@app/features/soverix_typing_style/TypingStyle.module.css';
import {TypingStyleApi, typingStyleErrorText} from '@app/features/soverix_typing_style/TypingStyleApi';
import {TypingStyleEmojis} from '@app/features/soverix_typing_style/TypingStyleIndicator';
import {
	typingAnimationText,
	typingStyleText,
	typingVerbText,
} from '@app/features/soverix_typing_style/TypingStyleMessages';
import TypingStyles from '@app/features/soverix_typing_style/TypingStyles';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Button} from '@app/features/ui/button/Button';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Popout} from '@app/features/ui/popover/PopoverPopout';
import Users from '@app/features/user/state/Users';
import {getEmojiURL} from '@app/features/user/utils/AvatarUtils';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import {
	SOVERIX_TYPING_ANIMATIONS,
	SOVERIX_TYPING_DEFAULT_ANIMATION,
	SOVERIX_TYPING_DEFAULT_VERB,
	SOVERIX_TYPING_STYLE_MAX_EMOJIS,
	SOVERIX_TYPING_VERBS,
	type SoverixTypingAnimation,
	type SoverixTypingVerb,
} from '@fluxer/constants/src/SoverixTypingStyleConstants';
import type {
	SoverixTypingStyle,
	SoverixTypingStyleEmoji,
	SoverixTypingStyleUpdateBody,
} from '@fluxer/schema/src/domains/user/SoverixTypingStyleSchemas';
import {useLingui} from '@lingui/react';
import {Trans} from '@lingui/react/macro';
import {PlusIcon, XIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useRef, useState} from 'react';

const DEFAULT_STYLE: SoverixTypingStyle = {
	emojis: [],
	animation: SOVERIX_TYPING_DEFAULT_ANIMATION,
	verb: SOVERIX_TYPING_DEFAULT_VERB,
};

const sameStyle = (a: SoverixTypingStyle, b: SoverixTypingStyle) => JSON.stringify(a) === JSON.stringify(b);

function toRequest(style: SoverixTypingStyle): SoverixTypingStyleUpdateBody['style'] {
	if (style.emojis.length === 0 && style.verb === SOVERIX_TYPING_DEFAULT_VERB) return null;
	return {
		emojis: style.emojis.map((emoji) => ('id' in emoji ? {id: emoji.id} : {name: emoji.name})),
		animation: style.animation,
		verb: style.verb,
	};
}

function fromPicker(emoji: FlatEmoji): SoverixTypingStyleEmoji {
	if (emoji.id && emoji.guildId) return {id: emoji.id, animated: emoji.animated === true};
	return {name: getSkinTonedSurrogate(emoji)};
}

const getPopoutClose = (renderProps: unknown): (() => void) => {
	const props = renderProps as {close?: unknown; requestClose?: unknown; onClose?: unknown};
	if (typeof props.close === 'function') return props.close as () => void;
	if (typeof props.requestClose === 'function') return props.requestClose as () => void;
	if (typeof props.onClose === 'function') return props.onClose as () => void;
	return () => {};
};

const SlotEmoji: React.FC<{emoji: SoverixTypingStyleEmoji}> = ({emoji}) => {
	if ('id' in emoji) {
		return (
			<img
				src={getEmojiURL({id: emoji.id, animated: false})}
				alt=""
				className={styles.slotEmoji}
				data-flx="soverix-typing-style.typing-style-section.slot-emoji.slot-emoji"
			/>
		);
	}
	const url = getUnicodeEmojiURL(emoji.name);
	return url ? (
		<img
			src={url}
			alt=""
			className={styles.slotEmoji}
			data-flx="soverix-typing-style.typing-style-section.slot-emoji.slot-emoji--2"
		/>
	) : (
		<span className={styles.slotEmoji} data-flx="soverix-typing-style.typing-style-section.slot-emoji.slot-emoji--3">
			{emoji.name}
		</span>
	);
};

const AddEmojiSlot: React.FC<{disabled: boolean; onSelect: (emoji: SoverixTypingStyleEmoji) => void}> = ({
	disabled,
	onSelect,
}) => {
	const buttonRef = useRef<HTMLButtonElement | null>(null);
	return (
		<Popout
			position="bottom-start"
			offsetMainAxis={8}
			offsetCrossAxis={0}
			returnFocusRef={buttonRef}
			render={(renderProps) => {
				const close = getPopoutClose(renderProps);
				return (
					<ExpressionPickerPopout
						onEmojiSelect={(emoji) => {
							onSelect(fromPicker(emoji));
							close();
						}}
						onClose={close}
						visibleTabs={['emojis']}
						data-flx="soverix-typing-style.typing-style-section.add-emoji-slot.expression-picker-popout"
					/>
				);
			}}
			data-flx="soverix-typing-style.typing-style-section.add-emoji-slot.popout"
		>
			<button
				ref={buttonRef}
				type="button"
				className={styles.slot}
				aria-label={typingStyleText('addEmoji')}
				aria-haspopup="dialog"
				disabled={disabled}
				data-flx="soverix-typing-style.typing-style-section.add-emoji-slot.slot.button"
			>
				<PlusIcon
					size={remFromPx(18)}
					weight="bold"
					aria-hidden="true"
					data-flx="soverix-typing-style.typing-style-section.add-emoji-slot.plus-icon"
				/>
			</button>
		</Popout>
	);
};

/** Preview of the composer typing row with the draft style, as others will see it. */
const TypingStylePreview: React.FC<{style: SoverixTypingStyle}> = observer(({style}) => {
	const user = Users.getCurrentUser();
	const a = (
		<span
			className={styles.previewName}
			data-flx="soverix-typing-style.typing-style-section.typing-style-preview.preview-name"
		>
			{user ? NicknameUtils.getNickname(user, null) : ''}
		</span>
	);
	return (
		<div
			className={styles.preview}
			aria-hidden={true}
			data-flx="soverix-typing-style.typing-style-section.typing-style-preview.preview"
		>
			<TypingStyleEmojis
				style={style}
				fallback={<Typing size={20} data-flx="soverix-typing-style.typing-style-section.typing-style-preview.typing" />}
				data-flx="soverix-typing-style.typing-style-section.typing-style-preview.typing-style-emojis"
			/>
			<span data-flx="soverix-typing-style.typing-style-section.typing-style-preview.span">
				{style.verb === SOVERIX_TYPING_DEFAULT_VERB ? (
					<Trans>{a} is typing...</Trans>
				) : (
					<>
						{a} {typingVerbText(style.verb)}
					</>
				)}
			</span>
		</div>
	);
});

/** Profile settings: the user's own typing indicator. */
export const TypingStyleSection: React.FC = observer(() => {
	useLingui();
	const {enabled, own} = TypingStyles;
	const saved = own?.style ?? DEFAULT_STYLE;
	const [draft, setDraft] = useState<SoverixTypingStyle>(saved);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [savedNotice, setSavedNotice] = useState(false);

	useEffect(() => {
		TypingStyles.ensure();
	}, []);
	const savedKey = JSON.stringify(saved);
	// Reset the draft only when the saved style changes.
	useEffect(() => {
		setDraft(saved);
	}, [savedKey]);

	if (!enabled || !own) return null;

	const change = (patch: Partial<SoverixTypingStyle>) => {
		setDraft((current) => ({...current, ...patch}));
		setError(null);
		setSavedNotice(false);
	};
	const send = async (style: SoverixTypingStyle) => {
		setSaving(true);
		setError(null);
		setSavedNotice(false);
		try {
			TypingStyles.setOwn(await TypingStyleApi.update({style: toRequest(style)}));
			setSavedNotice(true);
		} catch (failure) {
			setError(typingStyleErrorText(failure));
		} finally {
			setSaving(false);
		}
	};

	const hasEmojis = draft.emojis.length > 0;
	const dirty = !sameStyle(draft, saved);
	const isDefault = sameStyle(saved, DEFAULT_STYLE) && sameStyle(draft, DEFAULT_STYLE);
	const previewStyle: SoverixTypingStyle = hasEmojis ? draft : {...draft, animation: 'none'};

	return (
		<SettingsSection
			id="soverix-typing-style"
			title={typingStyleText('sectionTitle')}
			description={typingStyleText('sectionDescription')}
			data-flx="soverix-typing-style.typing-style-section.soverix-typing-style"
		>
			<div className={styles.section} data-flx="soverix-typing-style.typing-style-section.section">
				<div className={styles.field} data-flx="soverix-typing-style.typing-style-section.field">
					<span className={styles.label} data-flx="soverix-typing-style.typing-style-section.label">
						{typingStyleText('emojisLabel')}
					</span>
					<div className={styles.slots} data-flx="soverix-typing-style.typing-style-section.slots">
						{draft.emojis.map((emoji, index) => (
							<span
								key={`${index}:${'id' in emoji ? emoji.id : emoji.name}`}
								className={styles.slot}
								data-flx="soverix-typing-style.typing-style-section.slot"
							>
								<SlotEmoji emoji={emoji} data-flx="soverix-typing-style.typing-style-section.slot-emoji" />
								<button
									type="button"
									className={styles.slotRemove}
									aria-label={typingStyleText('removeEmoji')}
									disabled={saving}
									onClick={() => change({emojis: draft.emojis.filter((_, other) => other !== index)})}
									data-flx="soverix-typing-style.typing-style-section.slot-remove.change.button"
								>
									<XIcon
										size={remFromPx(10)}
										weight="bold"
										aria-hidden="true"
										data-flx="soverix-typing-style.typing-style-section.x-icon"
									/>
								</button>
							</span>
						))}
						{draft.emojis.length < SOVERIX_TYPING_STYLE_MAX_EMOJIS && (
							<AddEmojiSlot
								disabled={saving}
								onSelect={(emoji) => change({emojis: [...draft.emojis, emoji]})}
								data-flx="soverix-typing-style.typing-style-section.add-emoji-slot.change"
							/>
						)}
					</div>
					<span className={styles.hint} data-flx="soverix-typing-style.typing-style-section.hint">
						{typingStyleText('emojisHint')}
					</span>
				</div>
				<Combobox<SoverixTypingAnimation>
					label={typingStyleText('animationLabel')}
					value={hasEmojis ? draft.animation : SOVERIX_TYPING_DEFAULT_ANIMATION}
					options={SOVERIX_TYPING_ANIMATIONS.map((value) => ({value, label: typingAnimationText(value)}))}
					onChange={(animation) => change({animation})}
					disabled={saving || !hasEmojis}
					description={hasEmojis ? undefined : typingStyleText('animationNeedsEmoji')}
					isSearchable={false}
					data-flx="soverix-typing-style.typing-style-section.combobox.change"
				/>
				<Combobox<SoverixTypingVerb>
					label={typingStyleText('verbLabel')}
					value={draft.verb}
					options={SOVERIX_TYPING_VERBS.map((value) => ({value, label: typingVerbText(value)}))}
					onChange={(verb) => change({verb})}
					disabled={saving}
					isSearchable={false}
					data-flx="soverix-typing-style.typing-style-section.combobox.change--2"
				/>
				<div className={styles.field} data-flx="soverix-typing-style.typing-style-section.field--2">
					<span className={styles.label} data-flx="soverix-typing-style.typing-style-section.label--2">
						{typingStyleText('previewLabel')}
					</span>
					<TypingStylePreview
						style={previewStyle}
						data-flx="soverix-typing-style.typing-style-section.typing-style-preview"
					/>
					{Accessibility.useReducedMotion && hasEmojis && draft.animation !== 'none' && (
						<span className={styles.hint} data-flx="soverix-typing-style.typing-style-section.hint--2">
							{typingStyleText('reducedMotionNote')}
						</span>
					)}
				</div>
				<div className={styles.actions} data-flx="soverix-typing-style.typing-style-section.actions">
					<Button
						onClick={() => void send(draft)}
						disabled={!dirty}
						submitting={saving}
						data-flx="soverix-typing-style.typing-style-section.button"
					>
						{typingStyleText('save')}
					</Button>
					<Button
						variant="secondary"
						onClick={() => {
							setDraft(DEFAULT_STYLE);
							void send(DEFAULT_STYLE);
						}}
						disabled={saving || isDefault}
						data-flx="soverix-typing-style.typing-style-section.button.set-draft"
					>
						{typingStyleText('reset')}
					</Button>
				</div>
				{error && (
					<div className={styles.error} role="alert" data-flx="soverix-typing-style.typing-style-section.error">
						{error}
					</div>
				)}
				{savedNotice && !dirty && (
					<div className={styles.success} role="status" data-flx="soverix-typing-style.typing-style-section.success">
						{typingStyleText('saved')}
					</div>
				)}
			</div>
		</SettingsSection>
	);
});
