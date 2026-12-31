// SPDX-License-Identifier: AGPL-3.0-or-later

import {i18n, type MessageDescriptor} from '@lingui/core';

/*
 * Strings of the onboarding. Like the other Soverix features it ships its own catalog with explicit ids instead of the
 * upstream .po files. Production has no runtime ICU compiler: only the `audit_` texts and the ones in WITH_VALUES take
 * values.
 */
const T = {
	// The window
	title: {en: 'Welcome', hu: 'Üdvözlünk'},
	loading: {en: 'Loading…', hu: 'Betöltés…'},
	progress: {en: 'Step {step} of {count}', hu: '{step}. lépés, összesen {count}'},
	back: {en: 'Back', hu: 'Vissza'},
	next: {en: 'Next', hu: 'Tovább'},
	skip: {en: 'Skip the rest', hu: 'Kihagyom a többit'},
	later: {en: 'Later', hu: 'Később'},
	accept: {en: 'I accept', hu: 'Elfogadom'},
	finish: {en: 'Done', hu: 'Kész'},
	close: {en: 'Close', hu: 'Bezárás'},
	retry: {en: 'Try again', hu: 'Újra'},
	step_intro: {en: 'About us', hu: 'Kik vagyunk'},
	step_rules: {en: 'Rules', hu: 'Szabályzat'},
	step_roles: {en: 'Pick your roles', hu: 'Válassz rangokat'},
	step_channels: {en: 'Where to start', hu: 'Hol érdemes kezdeni'},
	rulesNote: {
		en: 'You can write, react and join voice channels once you accept these rules. You can look around until then.',
		hu: 'Írni, reagálni és hangcsatornához csatlakozni a szabályzat elfogadása után tudsz. Körülnézni addig is lehet.',
	},
	rulesAccepted: {en: 'You accepted these rules.', hu: 'Ezt a szabályzatot elfogadtad.'},
	rulesNone: {
		en: 'The text of the rules cannot be shown right now.',
		hu: 'A szabályzat szövege most nem jeleníthető meg.',
	},
	rolesNote: {
		en: 'You can change these later: open the menu of the community.',
		hu: 'Később is módosíthatod: nyisd meg a közösség menüjét.',
	},
	rolesWaiting: {
		en: 'You get these as soon as your account meets the verification level of the community:',
		hu: 'Ezeket akkor kapod meg, amikor a fiókod megfelel a közösség ellenőrzési szintjének:',
	},
	rolesNothing: {
		en: 'There are no roles that you can pick right now.',
		hu: 'Most nincs olyan rang, amelyet választhatnál.',
	},
	channelsNote: {
		en: 'You find these in the channel list.',
		hu: 'Ezeket a csatornalistában találod.',
	},
	goneTitle: {en: 'Nothing to do here', hu: 'Itt nincs teendőd'},
	goneText: {
		en: 'This community has turned this off in the meantime.',
		hu: 'Ez a közösség időközben kikapcsolta ezt a részt.',
	},
	// Later, from the menu of the community
	menuRules: {en: 'Rules', hu: 'Szabályzat'},
	menuRoles: {en: 'Pick roles', hu: 'Rangok választása'},
	menuBoth: {en: 'Rules and roles', hu: 'Szabályzat és rangok'},
	// Where writing is not possible yet
	barrier: {en: 'Accept the rules before you write here.', hu: 'Írás előtt fogadd el a szabályzatot.'},
	barrierAction: {en: 'Read the rules', hu: 'Szabályzat megnyitása'},
	blockedMessage: {
		en: 'Accept the rules of the community first.',
		hu: 'Előbb fogadd el a közösség szabályzatát.',
	},
	blockedDirect: {
		en: 'You can write to this person once you accept the rules of the community you share.',
		hu: 'Akkor írhatsz neki, ha elfogadtad a közös közösségetek szabályzatát.',
	},
	// Errors
	errorGeneric: {en: 'Something went wrong. Try again.', hu: 'Valami hiba történt. Próbáld újra!'},
	// Members see this one too, so it does not name the feature.
	errorDisabled: {en: 'This is turned off right now.', hu: 'Ez a rész most ki van kapcsolva.'},
	errorRulesChanged: {
		en: 'The rules have just changed. Please read them again.',
		hu: 'A szabályzat most változott meg. Olvasd el újra!',
	},
	errorRole: {en: 'This role cannot be picked any more.', hu: 'Ez a rang már nem választható.'},
	errorRoleLimit: {
		en: 'You have picked as many roles here as you can. Remove one first.',
		hu: 'Itt már kiválasztottad a megengedett számú rangot. Előbb vegyél le egyet!',
	},
	errorVerification: {
		en: 'Your account does not meet the verification level of the community yet.',
		hu: 'A fiókod még nem felel meg a közösség ellenőrzési szintjének.',
	},
	errorTimedOut: {
		en: 'You cannot change your roles while you are timed out.',
		hu: 'Amíg korlátozva vagy, nem módosíthatod a rangjaidat.',
	},
	errorTooFast: {en: 'Too fast. Wait a few seconds.', hu: 'Túl gyors voltál. Várj pár másodpercet!'},
	errorBlocked: {
		en: 'The text has something in it that is not allowed here.',
		hu: 'A szövegben olyasmi van, ami itt nem engedélyezett.',
	},
	errorNotHttps: {en: 'Links have to start with https://.', hu: 'A linkeknek https://-sel kell kezdődniük.'},
	errorRulesEmpty: {
		en: 'Add at least one rule, or turn the rules off.',
		hu: 'Adj meg legalább egy pontot, vagy kapcsold ki a szabályzatot!',
	},
	errorChannel: {en: 'One of the channels cannot be used.', hu: 'Az egyik csatorna nem használható.'},
	errorImage: {
		en: 'This image cannot be used. Choose a PNG, JPG, WebP or AVIF that is large enough.',
		hu: 'Ez a kép nem használható. Válassz elég nagy PNG, JPG, WebP vagy AVIF képet!',
	},
	errorIncomplete: {en: 'Fill in what is missing first.', hu: 'Előbb töltsd ki, ami hiányzik!'},
	// Settings
	tabLabel: {en: 'Onboarding', hu: 'Beléptetés'},
	tabDescription: {
		en: 'After joining, step by step. This is what new members see first, before the home page. People who are members already are not affected.',
		hu: 'Belépés után, lépésenként. Ezt látják először az új tagok, még a kezdőlap előtt. A mostani tagokat nem érinti.',
	},
	// Only while that tab is there
	tabApplications: {
		en: 'You can set who may join on the Applications tab.',
		hu: 'Azt, hogy ki léphet be, a Felvételi fülön állíthatod be.',
	},
	enable: {en: 'Turn on the onboarding', hu: 'Beléptetés bekapcsolása'},
	enableHint: {
		en: 'The welcome message of the community waits until the new member is done with it, at most a day after the rules.',
		hu: 'A közösség üdvözlő üzenete addig vár, amíg az új tag a végére nem ér, de a szabályzat után legfeljebb egy napig.',
	},
	sectionsTitle: {en: 'Steps', hu: 'Lépések'},
	section_intro: {en: 'Introduction', hu: 'Bemutatkozás'},
	section_intro_hint: {en: 'A picture and a text about who you are.', hu: 'Kép és szöveg arról, kik vagytok.'},
	section_rules: {en: 'Rules', hu: 'Szabályzat'},
	section_rules_hint: {
		en: 'Cannot be skipped. New members can only write, react and join voice after they accept them.',
		hu: 'Nem ugorható át. Az új tagok csak az elfogadása után írhatnak, reagálhatnak és csatlakozhatnak hanghoz.',
	},
	section_roles: {en: 'Role picker', hu: 'Rangválasztó'},
	section_roles_hint: {
		en: 'Shows the self-assignable roles of the community.',
		hu: 'A közösség önválasztott rangjait mutatja.',
	},
	section_channels: {en: 'Channel tour', hu: 'Csatornabemutató'},
	section_channels_hint: {
		en: 'At most 8 channels. Everybody sees only the ones they have access to.',
		hu: 'Legfeljebb 8 csatorna. Mindenki csak azt látja, amelyikhez hozzáfér.',
	},
	moveUp: {en: 'Move up', hu: 'Feljebb'},
	moveDown: {en: 'Move down', hu: 'Lejjebb'},
	remove: {en: 'Remove', hu: 'Törlés'},
	introTitle: {en: 'Title', hu: 'Cím'},
	introText: {en: 'Text', hu: 'Szöveg'},
	textHint: {
		en: 'Formatting works. Link a channel like this: {#general}',
		hu: 'Formázható. Csatornára így hivatkozhatsz: {#általános}',
	},
	imageHint: {
		en: 'A picture above the introduction. The step works without one too.',
		hu: 'Kép a bemutatkozás fölött. Nélküle is működik a lépés.',
	},
	rule: {en: 'Rule {number}', hu: '{number}. pont'},
	ruleTitle: {en: 'Title of the rule', hu: 'A pont címe'},
	ruleText: {en: 'Explanation (optional)', hu: 'Magyarázat (nem kötelező)'},
	ruleTitleMissing: {en: 'Give the rule a title.', hu: 'Adj címet a pontnak!'},
	ruleAdd: {en: 'Add a rule', hu: 'Új pont'},
	rulesVersionNote: {
		en: 'When you change the rules, people who have accepted them are not asked again.',
		hu: 'Ha módosítod a szabályzatot, a már elfogadó tagoktól nem kérünk új elfogadást.',
	},
	rolesAll: {en: 'Show every group', hu: 'Minden csoport látszik'},
	rolesAllHint: {
		en: 'Groups that you add later are shown too.',
		hu: 'A később felvett csoportok is megjelennek.',
	},
	rolesChoose: {en: 'Groups to show', hu: 'Megjelenő csoportok'},
	rolesEdit: {
		en: 'You can edit the groups on the Roles page of the community.',
		hu: 'A csoportokat a közösség Szerepkörök oldalán szerkesztheted.',
	},
	channel: {en: 'Channel', hu: 'Csatorna'},
	channelText: {en: 'Short description', hu: 'Rövid leírás'},
	channelChoose: {en: 'Choose a channel', hu: 'Válassz csatornát'},
	channelMissing: {en: 'Choose a channel.', hu: 'Válassz csatornát!'},
	channelUnknown: {en: 'Deleted channel', hu: 'Törölt csatorna'},
	channelAdd: {en: 'Add a channel', hu: 'Új csatorna'},
	warn_rules_empty: {
		en: 'There is no rule yet, so nobody has to accept anything.',
		hu: 'Még nincs egyetlen pont sem, ezért senkinek nem kell elfogadnia semmit.',
	},
	warn_roles_off: {
		en: 'Self-assignable roles are turned off here, so this step does not appear.',
		hu: 'Az önválasztott rangok itt ki vannak kapcsolva, ezért ez a lépés nem jelenik meg.',
	},
	warn_roles_empty: {
		en: 'There are no roles to pick in the chosen groups, so this step does not appear.',
		hu: 'A kiválasztott csoportokban nincs választható rang, ezért ez a lépés nem jelenik meg.',
	},
	warn_channel_missing: {
		en: 'One of the channels was deleted.',
		hu: 'Az egyik csatornát törölték.',
	},
	warn_channel_hidden: {en: 'New members cannot see this channel:', hu: 'Az új tagok nem látják ezt a csatornát:'},
	warn_content_blocked: {
		en: 'A text here is not allowed any more, so members do not see it.',
		hu: 'Az egyik itteni szöveg már nem engedélyezett, ezért a tagok nem látják.',
	},
	save: {en: 'Save', hu: 'Mentés'},
	saved: {en: 'Saved', hu: 'Elmentve'},
	reset: {en: 'Discard', hu: 'Elvetés'},
	preview: {en: 'Preview', hu: 'Előnézet'},
	previewNote: {
		en: 'This is what a new member sees, with what you have written so far.',
		hu: 'Így látja egy új tag, azzal, amit eddig beírtál.',
	},
	previewEmpty: {en: 'Turn on a step to see it here.', hu: 'Kapcsolj be egy lépést, és itt megnézheted.'},
	previewNothing: {
		en: 'Nothing to show in this step yet. New members do not see it.',
		hu: 'Ebben a lépésben még nincs mit mutatni. Az új tagok nem látják.',
	},
	previewSize: {en: 'Size of the preview', hu: 'Az előnézet mérete'},
	previewDesktop: {en: 'Computer', hu: 'Számítógép'},
	previewPhone: {en: 'Phone', hu: 'Telefon'},
	previewStep: {en: 'Step', hu: 'Lépés'},
	// Audit log
	audit_on: {en: 'Turned on the onboarding', hu: 'Bekapcsolta a beléptetést'},
	audit_off: {en: 'Turned off the onboarding', hu: 'Kikapcsolta a beléptetést'},
	audit_sections: {
		en: 'Changed the steps of the onboarding: {sections}',
		hu: 'Módosította a beléptetés lépéseit: {sections}',
	},
	audit_sections_none: {
		en: 'Turned off every step of the onboarding',
		hu: 'A beléptetés minden lépését kikapcsolta',
	},
	audit_intro: {en: 'Changed the introduction', hu: 'Módosította a bemutatkozást'},
	audit_rules: {en: 'Changed the rules', hu: 'Módosította a szabályzatot'},
	audit_roles: {en: 'Changed the role picker', hu: 'Módosította a rangválasztót'},
	audit_channels: {en: 'Changed the channel tour', hu: 'Módosította a csatornabemutatót'},
	audit_image: {en: 'Uploaded a picture for the introduction', hu: 'Képet töltött fel a bemutatkozáshoz'},
	audit_image_removed: {en: 'Removed the picture of the introduction', hu: 'Eltávolította a bemutatkozás képét'},
} as const;

export type OnboardingTextKey = keyof typeof T;

const WITH_VALUES: ReadonlySet<string> = new Set(['progress', 'rule'] satisfies Array<OnboardingTextKey>);

const idOf = (key: string) => `soverix.onboarding.${key}`;

type CompiledMessage = Array<string | [string]>;

function compile(key: string, text: string): CompiledMessage {
	if (!key.startsWith('audit_') && !WITH_VALUES.has(key)) return [text];
	return text
		.split(/(\{\w+\})/u)
		.filter((part) => part !== '')
		.map((part) => (part.startsWith('{') ? [part.slice(1, -1)] : part));
}

const catalog = (language: 'en' | 'hu') =>
	Object.fromEntries(Object.entries(T).map(([key, text]) => [idOf(key), compile(key, text[language])]));
const EN_MESSAGES = catalog('en');
const HU_MESSAGES = catalog('hu');
const SENTINEL_ID = idOf('title');

export function onboardingText(key: OnboardingTextKey, values?: Record<string, string | number>): string {
	return i18n._(idOf(key), values);
}

/** For upstream code that takes a descriptor. */
export function onboardingDescriptor(key: OnboardingTextKey): MessageDescriptor {
	return {id: idOf(key)};
}

function install(): void {
	const locale = i18n.locale;
	if (!locale || Object.hasOwn(i18n.messages, SENTINEL_ID)) return;
	i18n.load(locale, locale === 'hu' || locale.startsWith('hu-') ? HU_MESSAGES : EN_MESSAGES);
}

i18n.on('change', install);
install();
