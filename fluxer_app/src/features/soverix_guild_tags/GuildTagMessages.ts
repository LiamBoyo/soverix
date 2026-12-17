// SPDX-License-Identifier: AGPL-3.0-or-later

import {i18n, type MessageDescriptor} from '@lingui/core';
import {msg} from '@lingui/core/macro';

/*
 * Soverix guild tag strings. Like Soverix Social, they ship their own catalog with explicit ids instead of the
 * upstream .po files, so upstream merges never touch them. Production has no runtime ICU compiler, so the
 * catalog holds plain text only.
 */
const T = {
	tabLabel: {en: 'Server tag', hu: 'Szerver-tag'},
	tabDescription: {
		en: 'Members can wear this short tag next to their name in every community.',
		hu: 'A tagok ezt a rövid taget viselhetik a nevük mellett, minden közösségben.',
	},
	enable: {en: 'Turn on the server tag', hu: 'Szerver-tag bekapcsolása'},
	publicWarning: {
		en: 'While the tag is on, anyone who sees it can open a card with the name, icon and member count of this community, even without being a member.',
		hu: 'Amíg a tag be van kapcsolva, bárki, aki látja, megnyithat egy kártyát a közösség nevével, ikonjával és taglétszámával, akkor is, ha nem tag.',
	},
	tagField: {en: 'Tag', hu: 'Tag'},
	tagHint: {en: '2 to 4 characters, only A–Z and 0–9.', hu: '2–4 karakter, csak A–Z és 0–9.'},
	badgeField: {en: 'Badge', hu: 'Jelvény'},
	badgeStyle: {en: 'Badge style', hu: 'Jelvény stílusa'},
	styleClassic: {en: 'Classic', hu: 'Klasszikus'},
	stylePixel: {en: 'Pixel art', hu: 'Pixelart'},
	colorVariant: {en: 'Color variant', hu: 'Színváltozat'},
	cardColorField: {en: 'Card color', hu: 'Kártya színe'},
	errorIcon: {
		en: 'This icon is no longer available. Choose another one.',
		hu: 'Ez az ikon már nem elérhető. Válassz másikat.',
	},
	badge_star: {en: 'Star', hu: 'Csillag'},
	badge_heart: {en: 'Heart', hu: 'Szív'},
	badge_crown: {en: 'Crown', hu: 'Korona'},
	badge_shield: {en: 'Shield', hu: 'Pajzs'},
	badge_sword: {en: 'Sword', hu: 'Kard'},
	badge_flame: {en: 'Flame', hu: 'Láng'},
	badge_lightning: {en: 'Lightning', hu: 'Villám'},
	badge_leaf: {en: 'Leaf', hu: 'Levél'},
	badge_moon: {en: 'Moon', hu: 'Hold'},
	badge_sun: {en: 'Sun', hu: 'Nap'},
	badge_snowflake: {en: 'Snowflake', hu: 'Hópehely'},
	badge_drop: {en: 'Drop', hu: 'Csepp'},
	badge_diamond: {en: 'Diamond', hu: 'Gyémánt'},
	badge_skull: {en: 'Skull', hu: 'Koponya'},
	badge_ghost: {en: 'Ghost', hu: 'Szellem'},
	badge_rocket: {en: 'Rocket', hu: 'Rakéta'},
	badge_game: {en: 'Game controller', hu: 'Kontroller'},
	badge_music: {en: 'Music', hu: 'Zene'},
	badge_paw: {en: 'Paw', hu: 'Mancs'},
	badge_planet: {en: 'Planet', hu: 'Bolygó'},
	colorField: {en: 'Badge color', hu: 'Jelvény színe'},
	preview: {en: 'Preview', hu: 'Előnézet'},
	previewNote: {
		en: 'Only you can see this. Try any icon and color, nothing changes until you save.',
		hu: 'Ezt csak te látod. Bármelyik ikont és színt kipróbálhatod, mentésig semmi sem változik.',
	},
	previewReset: {en: 'Back to the saved tag', hu: 'Vissza a mentett taghez'},
	save: {en: 'Save', hu: 'Mentés'},
	saved: {en: 'Server tag saved.', hu: 'A szerver-tag elmentve.'},
	cooldownNote: {
		en: 'After the first setup, the tag can be changed or turned off once every 24 hours.',
		hu: 'Az első beállítás után a tag 24 óránként egyszer módosítható vagy kapcsolható ki.',
	},
	cooldownUntil: {
		en: 'You can keep trying icons in the preview. Next save possible:',
		hu: 'Az előnézetben addig is próbálgathatod az ikonokat. Legközelebb menthető:',
	},
	staffDisabled: {
		en: 'Soverix staff turned off the tag of this community. You cannot change it.',
		hu: 'A Soverix staff letiltotta ennek a közösségnek a tagjét. Nem módosíthatod.',
	},
	profileTitle: {en: 'Server tag', hu: 'Szerver-tag'},
	profileDescription: {
		en: 'Choose a tag from one of your communities. Everyone sees it next to your name.',
		hu: 'Válassz taget az egyik közösségedből. Mindenki látja a neved mellett.',
	},
	none: {en: 'No tag', hu: 'Nincs tag'},
	noOptions: {
		en: 'None of your communities has a tag yet.',
		hu: 'Egyik közösségednek sincs még tagje.',
	},
	openCard: {en: 'Show the community of this tag', hu: 'A taghez tartozó közösség megnyitása'},
	members: {en: 'Members:', hu: 'Tagok:'},
	join: {en: 'Join', hu: 'Csatlakozás'},
	open: {en: 'Open', hu: 'Megnyitás'},
	cardUnavailable: {en: 'This tag is no longer active.', hu: 'Ez a tag már nem aktív.'},
	errorGeneric: {en: 'Something went wrong. Try again.', hu: 'Valami hiba történt. Próbáld újra.'},
	errorInvalid: {
		en: 'The tag must be 2 to 4 characters, only A–Z and 0–9.',
		hu: 'A tag 2–4 karakter lehet, csak A–Z és 0–9.',
	},
	errorBlocked: {en: 'This tag is reserved or not allowed.', hu: 'Ez a tag foglalt vagy nem engedélyezett.'},
	errorCooldown: {
		en: 'The tag can be changed once every 24 hours.',
		hu: 'A tag 24 óránként egyszer módosítható.',
	},
	errorDisabled: {
		en: 'Server tags are turned off on this instance.',
		hu: 'A szerver-tagek ki vannak kapcsolva ezen a példányon.',
	},
} as const;

export type GuildTagTextKey = keyof typeof T;

const idOf = (key: string) => `soverix.guild_tag.${key}`;
const catalog = (language: 'en' | 'hu') =>
	Object.fromEntries(Object.entries(T).map(([key, text]) => [idOf(key), [text[language]]]));
const EN_MESSAGES = catalog('en');
const HU_MESSAGES = catalog('hu');
const SENTINEL_ID = idOf('tabLabel');

export function guildTagText(key: GuildTagTextKey): string {
	return i18n._(idOf(key));
}

/** For upstream lists that take a descriptor. The id and the text must match `tabLabel`. */
export const GUILD_TAG_TAB_DESCRIPTOR: MessageDescriptor = msg({
	id: 'soverix.guild_tag.tabLabel',
	message: 'Server tag',
	comment: 'Community settings tab for the Soverix server tag.',
});

function install(): void {
	const locale = i18n.locale;
	if (!locale || Object.hasOwn(i18n.messages, SENTINEL_ID)) return;
	i18n.load(locale, locale === 'hu' || locale.startsWith('hu-') ? HU_MESSAGES : EN_MESSAGES);
}

i18n.on('change', install);
install();
