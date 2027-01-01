// SPDX-License-Identifier: AGPL-3.0-or-later

import {EmojiPickerPopout} from '@app/features/emoji/components/popouts/EmojiPickerPopout';
import type {FlatEmoji} from '@app/features/emoji/types/EmojiTypes';
import {getSkinTonedSurrogate} from '@app/features/expressions/utils/SkinToneUtils';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import FocusRing from '@app/features/ui/focus_ring/FocusRing';
import {Popout} from '@app/features/ui/popover/PopoverPopout';
import MobileLayout from '@app/features/ui/state/MobileLayout';
import {useLingui} from '@lingui/react/macro';
import {SmileyIcon} from '@phosphor-icons/react';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';

/**
 * The text an emoji becomes in a post: a custom emoji is `<:name:id>` (`<a:name:id>` animated), the
 * same as chat messages send, and the markdown renders it from any community by id; a Unicode emoji
 * is the character itself with the chosen skin tone.
 */
export function emojiText(emoji: FlatEmoji): string {
	if (emoji.id && emoji.guildId) {
		return `<${emoji.animated ? 'a' : ''}:${emoji.name}:${emoji.id}>`;
	}
	return getSkinTonedSurrogate(emoji) || `:${emoji.name}:`;
}

/**
 * The chat's emoji picker, without a channel: which custom emoji are usable is decided as in DMs
 * (the Fluxer `feature_global_expressions` limit). Only the client checks it; a server-side check is
 * a to-do should external emoji become a premium feature (PLAN-social-20261201.md).
 */
export const SocialEmojiButton = observer(
	({
		textareaRef,
		value,
		onChange,
		small,
	}: {
		textareaRef: React.RefObject<HTMLTextAreaElement | null>;
		value: string;
		onChange: (next: string) => void;
		small?: boolean;
	}) => {
		const {i18n} = useLingui();
		// Like the forum composer: the picker is a desktop popout; mobile layouts use the system keyboard.
		if (MobileLayout.enabled) return null;

		const insert = (emoji: FlatEmoji) => {
			const text = emojiText(emoji);
			const input = textareaRef.current;
			const start = input?.selectionStart ?? value.length;
			const end = input?.selectionEnd ?? start;
			onChange(`${value.slice(0, start)}${text}${value.slice(end)}`);
			requestAnimationFrame(() => {
				const element = textareaRef.current;
				if (!element) return;
				element.focus();
				element.setSelectionRange(start + text.length, start + text.length);
			});
		};

		return (
			<Popout
				position="top-start"
				render={({onClose}) => (
					<EmojiPickerPopout
						channelId={null}
						handleSelect={insert}
						onClose={onClose}
						data-flx="soverix-social.social-emoji-button.emoji-picker-popout"
					/>
				)}
				tooltip={i18n._(S.addEmoji)}
				data-flx="soverix-social.social-emoji-button.popout"
			>
				<FocusRing offset={-2} data-flx="soverix-social.social-emoji-button.focus-ring">
					<button
						type="button"
						className={clsx(styles.iconButton, small && styles.iconButtonSmall)}
						aria-label={i18n._(S.addEmoji)}
						data-flx="soverix-social.social-emoji-button.icon-button"
					>
						<SmileyIcon size={20} data-flx="soverix-social.social-emoji-button.smiley-icon" />
					</button>
				</FocusRing>
			</Popout>
		);
	},
);
