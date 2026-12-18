// SPDX-License-Identifier: AGPL-3.0-or-later

import type {SoverixTypingAnimation, SoverixTypingVerb} from '@fluxer/constants/src/SoverixTypingStyleConstants';
import {i18n} from '@lingui/core';

/*
 * Soverix typing indicator strings. Like the guild tags, they ship their own catalog with explicit ids instead of
 * the upstream .po files, so upstream merges never touch them. Production has no runtime ICU compiler, so the
 * catalog holds plain text only: a verb follows the name of the typist.
 */
const T = {
	sectionTitle: {en: 'Typing indicator', hu: 'Gépelés-jelző'},
	sectionDescription: {
		en: 'Choose what others see while you type: up to 3 emojis instead of the dots, an animation and a verb. They see it when only you are typing.',
		hu: 'Válaszd ki, mit látnak mások, amíg gépelsz: legfeljebb 3 emojit a pöttyök helyett, animációt és igét. Akkor látszik, ha csak te gépelsz.',
	},
	emojisLabel: {en: 'Emojis', hu: 'Emojik'},
	emojisHint: {
		en: 'Up to 3. Custom emojis must come from a community you are a member of. Without emojis the dots stay.',
		hu: 'Legfeljebb 3. Egyéni emoji csak olyan közösségből lehet, amelynek tagja vagy. Emoji nélkül a pöttyök maradnak.',
	},
	addEmoji: {en: 'Add an emoji', hu: 'Emoji hozzáadása'},
	removeEmoji: {en: 'Remove this emoji', hu: 'Emoji eltávolítása'},
	animationLabel: {en: 'Animation', hu: 'Animáció'},
	animation_none: {en: 'None', hu: 'Nincs'},
	animation_pulse: {en: 'Pulse', hu: 'Pulzálás'},
	animation_ring: {en: 'Ring', hu: 'Csengés'},
	animation_wave: {en: 'Wave', hu: 'Hullám'},
	animationNeedsEmoji: {en: 'Add an emoji to animate it.', hu: 'Az animációhoz adj hozzá emojit.'},
	verbLabel: {en: 'Verb', hu: 'Ige'},
	verb_typing: {en: 'is typing…', hu: 'ír…'},
	verb_yapping: {en: 'is yapping…', hu: 'jár a szája…'},
	verb_venting: {en: 'is venting…', hu: 'kiönti a lelkét…'},
	verb_oversharing: {en: 'is oversharing…', hu: 'túl sokat oszt meg…'},
	verb_barking: {en: 'is barking…', hu: 'ugat…'},
	verb_babbling: {en: 'is babbling…', hu: 'hadovál…'},
	verb_daydreaming: {en: 'is daydreaming…', hu: 'álmodozik…'},
	verb_meowing: {en: 'is meowing…', hu: 'nyávog…'},
	verb_howling: {en: 'is howling…', hu: 'vonyít…'},
	verb_purring: {en: 'is purring…', hu: 'dorombol…'},
	verb_growling: {en: 'is growling…', hu: 'morog…'},
	verb_awooing: {en: 'is awooing…', hu: 'auuuzik…'},
	verb_chirping: {en: 'is chirping…', hu: 'csiripel…'},
	verb_plotting: {en: 'is plotting…', hu: 'tervez valamit…'},
	previewLabel: {en: 'Preview', hu: 'Előnézet'},
	reducedMotionNote: {
		en: 'Reduced motion is on, so the preview does not move. Others see the animation unless they turned it off too.',
		hu: 'A csökkentett mozgás be van kapcsolva, ezért az előnézet nem mozog. Mások látják az animációt, hacsak ők is ki nem kapcsolták.',
	},
	save: {en: 'Save', hu: 'Mentés'},
	reset: {en: 'Reset', hu: 'Visszaállítás'},
	saved: {en: 'Typing indicator saved.', hu: 'A gépelés-jelző elmentve.'},
	showOthers: {
		en: 'Show the custom typing indicators of others',
		hu: 'Mások egyéni gépelés-jelzésének megjelenítése',
	},
	showOthersHint: {
		en: 'When this is off, you see the default dots and text for everyone.',
		hu: 'Kikapcsolva mindenkinél az alap pöttyöket és szöveget látod.',
	},
	errorGeneric: {en: 'Something went wrong. Try again.', hu: 'Valami hiba történt. Próbáld újra.'},
	errorDisabled: {
		en: 'Custom typing indicators are turned off on this instance.',
		hu: 'Az egyéni gépelés-jelző ki van kapcsolva ezen a példányon.',
	},
	errorEmoji: {
		en: 'Use a custom emoji from a community you are a member of.',
		hu: 'Olyan közösség egyéni emojiját használd, amelynek tagja vagy.',
	},
} as const;

export type TypingStyleTextKey = keyof typeof T;

const idOf = (key: string) => `soverix.typing_style.${key}`;
const catalog = (language: 'en' | 'hu') =>
	Object.fromEntries(Object.entries(T).map(([key, text]) => [idOf(key), [text[language]]]));
const EN_MESSAGES = catalog('en');
const HU_MESSAGES = catalog('hu');
const SENTINEL_ID = idOf('sectionTitle');

export function typingStyleText(key: TypingStyleTextKey): string {
	return i18n._(idOf(key));
}

export const typingVerbText = (verb: SoverixTypingVerb) => typingStyleText(`verb_${verb}`);
export const typingAnimationText = (animation: SoverixTypingAnimation) => typingStyleText(`animation_${animation}`);

function install(): void {
	const locale = i18n.locale;
	if (!locale || Object.hasOwn(i18n.messages, SENTINEL_ID)) return;
	i18n.load(locale, locale === 'hu' || locale.startsWith('hu-') ? HU_MESSAGES : EN_MESSAGES);
}

i18n.on('change', install);
install();
