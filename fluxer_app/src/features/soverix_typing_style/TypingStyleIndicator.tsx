// SPDX-License-Identifier: AGPL-3.0-or-later

import Accessibility from '@app/features/accessibility/state/Accessibility';
import {useShouldAnimate} from '@app/features/app/hooks/useShouldAnimate';
import {getEmojiURL as getUnicodeEmojiURL} from '@app/features/expressions/utils/EmojiUtils';
import styles from '@app/features/soverix_typing_style/TypingStyle.module.css';
import {typingVerbText} from '@app/features/soverix_typing_style/TypingStyleMessages';
import TypingStyles, {typingStyleEmojiKey} from '@app/features/soverix_typing_style/TypingStyles';
import type {User} from '@app/features/user/models/User';
import {getEmojiURL} from '@app/features/user/utils/AvatarUtils';
import type {
	SoverixTypingStyle,
	SoverixTypingStyleEmoji,
} from '@fluxer/schema/src/domains/user/SoverixTypingStyleSchemas';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type {CSSProperties, ReactNode} from 'react';

const ANIMATION_CLASS = {none: null, pulse: styles.pulse, ring: styles.ring, wave: styles.wave} as const;

const TypingEmoji = observer(
	({emoji, index, animate}: {emoji: SoverixTypingStyleEmoji; index: number; animate: boolean}) => {
		const style = {'--soverix-typing-index': index} as CSSProperties;
		const onError = () => TypingStyles.markEmojiBroken(emoji);
		if ('id' in emoji) {
			return (
				<img
					src={getEmojiURL({id: emoji.id, animated: emoji.animated && animate})}
					alt=""
					draggable={false}
					className={styles.emoji}
					style={style}
					onError={onError}
					data-flx="soverix-typing-style.typing-style-indicator.typing-emoji.emoji"
				/>
			);
		}
		const url = getUnicodeEmojiURL(emoji.name);
		if (!url) {
			return (
				<span
					className={clsx(styles.emoji, styles.emojiText)}
					style={style}
					data-flx="soverix-typing-style.typing-style-indicator.typing-emoji.emoji--2"
				>
					{emoji.name}
				</span>
			);
		}
		return (
			<img
				src={url}
				alt=""
				draggable={false}
				className={styles.emoji}
				style={style}
				onError={onError}
				data-flx="soverix-typing-style.typing-style-indicator.typing-emoji.emoji--3"
			/>
		);
	},
);

/**
 * The emojis of a typing style in place of the dots. `fallback` (the default dots) shows when the style has no
 * emojis or any of them failed to load. Under reduced motion nothing moves and animated emojis stay still.
 */
export const TypingStyleEmojis = observer(
	({style, fallback, className}: {style: SoverixTypingStyle; fallback: ReactNode; className?: string}) => {
		const reducedMotion = Accessibility.useReducedMotion;
		const animateEmoji = useShouldAnimate({kind: 'emoji'}) && !reducedMotion;
		if (style.emojis.length === 0 || TypingStyles.hasBrokenEmoji(style)) return fallback;
		const animationClass = reducedMotion ? null : ANIMATION_CLASS[style.animation];
		return (
			<span
				className={clsx(styles.emojis, animationClass, className)}
				aria-hidden={true}
				data-flx="soverix-typing-style.typing-style-indicator.typing-style-emojis.emojis"
			>
				{style.emojis.map((emoji, index) => (
					<TypingEmoji
						key={`${index}:${typingStyleEmojiKey(emoji)}`}
						emoji={emoji}
						index={index}
						animate={animateEmoji}
						data-flx="soverix-typing-style.typing-style-indicator.typing-style-emojis.typing-emoji"
					/>
				))}
			</span>
		);
	},
);

/** Wraps the default dots of the composer typing row. Only a single typist gets a custom indicator. */
export const TypingStyleSlot = observer(
	({typingUsers, children}: {typingUsers: ReadonlyArray<User>; children: ReactNode}) => {
		const style = typingUsers.length === 1 ? TypingStyles.styleFor(typingUsers[0]!.id) : null;
		if (!style) return children;
		return (
			<TypingStyleEmojis
				style={style}
				fallback={children}
				data-flx="soverix-typing-style.typing-style-indicator.typing-style-slot.typing-style-emojis"
			/>
		);
	},
);

/** "<name> is yapping…" for a single typist with a custom verb, or null for the default text. */
export function getTypingStyleText(typingUsers: ReadonlyArray<User>, name: ReactNode): ReactNode | null {
	if (typingUsers.length !== 1) return null;
	const verb = TypingStyles.styleFor(typingUsers[0]!.id)?.verb;
	if (!verb || verb === 'typing') return null;
	return (
		<>
			{name} {typingVerbText(verb)}
		</>
	);
}
