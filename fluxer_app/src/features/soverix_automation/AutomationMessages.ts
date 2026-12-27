// SPDX-License-Identifier: AGPL-3.0-or-later

import {AUTO_ROLE_TEXTS} from '@app/features/soverix_automation/AutoRoleTexts';
import {CASE_TEXTS} from '@app/features/soverix_automation/CaseTexts';
import {PROTECTION_TEXTS} from '@app/features/soverix_automation/ProtectionTexts';
import {WORD_FILTER_TEXTS} from '@app/features/soverix_automation/WordFilterTexts';
import {i18n, type MessageDescriptor} from '@lingui/core';

/*
 * Soverix automation strings. They ship their own catalog with explicit ids instead of the upstream .po files, see
 * GuildTagMessages. Production has no runtime ICU compiler: the texts are plain, so {user} stays {user}. Only the
 * audit_ rows take values, their {name} parts are turned into compiled tokens below.
 */
const T = {
	...WORD_FILTER_TEXTS,
	...AUTO_ROLE_TEXTS,
	...PROTECTION_TEXTS,
	...CASE_TEXTS,
	tabLabel: {en: 'Automation', hu: 'Automatizálás'},
	tabDescription: {
		en: 'Soverix can do these for you without a bot. The messages come from an account of Soverix.',
		hu: 'A Soverix ezeket bot nélkül is elvégzi helyetted. Az üzeneteket a Soverix saját fiókja küldi.',
	},
	back: {en: 'All automations', hu: 'Összes automatizálás'},
	stateOn: {en: 'On', hu: 'Bekapcsolva'},
	stateOff: {en: 'Off', hu: 'Kikapcsolva'},
	stateUnsaved: {en: 'Not saved yet', hu: 'Még nincs mentve'},
	stateAttention: {en: 'Needs attention', hu: 'Figyelmet igényel'},
	welcomeCard: {
		en: 'Greets every new member in a channel you choose.',
		hu: 'Minden új tagot üdvözöl a választott csatornában.',
	},
	goodbyeCard: {
		en: 'Says goodbye to members who leave on their own.',
		hu: 'Elbúcsúzik azoktól, akik maguktól lépnek ki.',
	},
	testTitle: {en: 'Try it out', hu: 'Próbáld ki'},
	welcomeTestNote: {
		en: 'Sends the text above to the chosen channel, as if you had just joined. Everyone who sees the channel sees it. It works before saving too.',
		hu: 'Elküldi a fenti szöveget a választott csatornába, mintha most léptél volna be. Mindenki látja, aki a csatornát látja. Mentés előtt is működik.',
	},
	goodbyeTestNote: {
		en: 'Sends the text above to the chosen channel, as if you had just left. Everyone who sees the channel sees it. It works before saving too.',
		hu: 'Elküldi a fenti szöveget a választott csatornába, mintha most léptél volna ki. Mindenki látja, aki a csatornát látja. Mentés előtt is működik.',
	},
	testSend: {en: 'Send a test message', hu: 'Teszt üzenet küldése'},
	testDelete: {en: 'Delete the test message', hu: 'Teszt üzenet törlése'},
	testSent: {en: 'Test message sent.', hu: 'A teszt üzenet elküldve.'},
	testDeleted: {en: 'Test message deleted.', hu: 'A teszt üzenet törölve.'},
	welcomeTitle: {en: 'Welcome message', hu: 'Üdvözlő üzenet'},
	welcomeDescription: {
		en: 'Every new member gets their own message. When many people join at once, the messages go out one after another. They wait during a detected raid. Bots are not greeted.',
		hu: 'Minden új tag külön üzenetet kap. Ha egyszerre sokan csatlakoznak, az üzenetek egymás után mennek ki. Észlelt raid alatt várnak. Botoknak nem jár üdvözlés.',
	},
	welcomeEnable: {en: 'Greet new members', hu: 'Új tagok üdvözlése'},
	goodbyeTitle: {en: 'Goodbye message', hu: 'Búcsúüzenet'},
	goodbyeDescription: {
		en: 'Sent only when someone leaves on their own, not after a kick, a ban or an account deletion. Everyone who sees the channel learns that they left.',
		hu: 'Csak akkor megy ki, ha valaki magától lép ki, kirúgás, kitiltás és fióktörlés után nem. A távozást mindenki megtudja, aki látja a csatornát.',
	},
	goodbyeEnable: {en: 'Say goodbye to members who leave', hu: 'Búcsú a távozó tagoktól'},
	channel: {en: 'Channel', hu: 'Csatorna'},
	chooseChannel: {en: 'Choose a channel', hu: 'Válassz csatornát'},
	text: {en: 'Text', hu: 'Szöveg'},
	insert: {en: 'Insert:', hu: 'Beszúrás:'},
	insertChannel: {en: 'Link a channel', hu: 'Csatorna hivatkozása'},
	insert_user: {en: 'Mention of the member', hu: 'A tag megemlítése'},
	insert_username: {en: 'Name of the member', hu: 'A tag neve'},
	insert_server: {en: 'Name of the community', hu: 'A közösség neve'},
	insert_membercount: {en: 'Number of members', hu: 'A tagok száma'},
	channelHint: {
		en: 'A linked channel shows as {#name} here. The link notifies nobody.',
		hu: 'A hivatkozott csatorna itt {#név} formában látszik. A hivatkozás nem küld értesítést senkinek.',
	},
	goodbyeHint: {
		en: 'Someone who left cannot be mentioned, so {user} shows their name here.',
		hu: 'Aki kilépett, azt nem lehet megemlíteni, ezért itt a {user} is a nevét mutatja.',
	},
	preview: {en: 'Preview', hu: 'Előnézet'},
	previewNote: {
		en: 'This is how it would look with your name. Nothing is sent.',
		hu: 'Így nézne ki a te neveddel. Semmi nem kerül elküldésre.',
	},
	previewEmpty: {en: 'Write a text to see the preview.', hu: 'Írj szöveget, és itt látod az előnézetet.'},
	systemTag: {en: 'SYSTEM', hu: 'RENDSZER'},
	senderDmBarrier: {
		en: "These are automatic messages. You can't reply here, nobody reads it.",
		hu: 'Ezek automatikus üzenetek. Itt nem tudsz válaszolni, mert senki nem olvassa.',
	},
	builtInNotice: {
		en: 'The built-in join message is on too, so new members are announced twice.',
		hu: 'A beépített csatlakozási üzenet is be van kapcsolva, ezért az új tagokról két üzenet jelenik meg.',
	},
	builtInHide: {en: 'Turn off the built-in message', hu: 'Beépített üzenet kikapcsolása'},
	warn_channel_missing: {
		en: 'Nothing is sent: the channel was deleted or cannot hold messages. Choose another one.',
		hu: 'Nem megy ki üzenet: a csatornát törölték, vagy nem lehet bele írni. Válassz másikat.',
	},
	warn_channel_hidden: {
		en: 'New members cannot see this channel, because @everyone may not view it.',
		hu: 'Az új tagok nem látják ezt a csatornát, mert az @everyone nem tekintheti meg.',
	},
	warn_link_missing: {
		en: 'The text links to a channel that was deleted.',
		hu: 'A szöveg egy törölt csatornára hivatkozik.',
	},
	warn_link_hidden: {
		en: 'New members cannot see this linked channel:',
		hu: 'Az új tagok nem látják ezt a hivatkozott csatornát:',
	},
	defaultWelcome: {en: 'Welcome to {server}, {user}!', hu: 'Üdv a(z) {server} szerveren, {user}!'},
	defaultWelcomeIntro: {en: ' Introduce yourself in', hu: ' Mutatkozz be itt:'},
	defaultWelcomeRules: {en: ' Read the rules in', hu: ' Olvasd el a szabályokat:'},
	defaultWelcomeAndRules: {en: ', and read the rules in', hu: ', és olvasd el a szabályokat:'},
	defaultGoodbye: {
		en: '{username} left. We are {membercount} now.',
		hu: '{username} kilépett. Most {membercount} tagunk van.',
	},
	save: {en: 'Save', hu: 'Mentés'},
	reset: {en: 'Reset', hu: 'Visszaállítás'},
	saved: {en: 'Automation saved.', hu: 'Az automatizálás elmentve.'},
	errorGeneric: {en: 'Something went wrong. Try again.', hu: 'Valami hiba történt. Próbáld újra.'},
	errorBlocked: {
		en: 'The text contains a phrase or a link that is not allowed on this instance.',
		hu: 'A szöveg ezen a példányon tiltott kifejezést vagy linket tartalmaz.',
	},
	errorChannelForbidden: {
		en: 'You can only choose a channel you can see and write to yourself.',
		hu: 'Csak olyan csatornát választhatsz, amit te is látsz, és ahova te is írhatsz.',
	},
	errorChannelUnavailable: {
		en: 'Soverix cannot write to this channel. Choose a text or announcement channel.',
		hu: 'A Soverix nem tud ebbe a csatornába írni. Válassz szöveges vagy közleménycsatornát.',
	},
	errorDisabled: {
		en: 'Automation is turned off on this instance.',
		hu: 'Az automatizálás ki van kapcsolva ezen a példányon.',
	},
	errorIncomplete: {
		en: 'Choose a channel and write a text first.',
		hu: 'Előbb válassz csatornát, és írj szöveget.',
	},
	errorLinkUnavailable: {
		en: 'The text links to a channel that is not in this community.',
		hu: 'A szöveg olyan csatornára hivatkozik, ami nincs ebben a közösségben.',
	},
	errorUnknownChannel: {
		en: 'There is no channel with this name, or there are several. Use the channel picker:',
		hu: 'Nincs ilyen nevű csatorna, vagy több is van. Használd a csatornaválasztót:',
	},
	errorTooLong: {en: 'The text is too long.', hu: 'A szöveg túl hosszú.'},
	audit_welcome_test: {en: 'Sent a test welcome message', hu: 'Teszt üdvözlő üzenetet küldött'},
	audit_goodbye_test: {en: 'Sent a test goodbye message', hu: 'Teszt búcsúüzenetet küldött'},
	audit_welcome_on: {en: 'Turned on the welcome message', hu: 'Bekapcsolta az üdvözlő üzenetet'},
	audit_welcome_off: {en: 'Turned off the welcome message', hu: 'Kikapcsolta az üdvözlő üzenetet'},
	audit_welcome_channel: {
		en: 'Set the welcome message channel to {channel}',
		hu: 'Az üdvözlő üzenet csatornája ez lett: {channel}',
	},
	audit_welcome_text: {en: 'Changed the welcome message', hu: 'Módosította az üdvözlő üzenet szövegét'},
	audit_goodbye_on: {en: 'Turned on the goodbye message', hu: 'Bekapcsolta a búcsúüzenetet'},
	audit_goodbye_off: {en: 'Turned off the goodbye message', hu: 'Kikapcsolta a búcsúüzenetet'},
	audit_goodbye_channel: {
		en: 'Set the goodbye message channel to {channel}',
		hu: 'A búcsúüzenet csatornája ez lett: {channel}',
	},
	audit_goodbye_text: {en: 'Changed the goodbye message', hu: 'Módosította a búcsúüzenet szövegét'},
	audit_queue: {
		en: 'Warning: more than {limit} welcome messages are waiting in the queue',
		hu: 'Figyelmeztetés: több mint {limit} üdvözlő üzenet vár a sorban',
	},
} as const;

export type AutomationTextKey = keyof typeof T;

const idOf = (key: string) => `soverix.automation.${key}`;

type CompiledMessage = Array<string | [string]>;

function compile(key: string, text: string): CompiledMessage {
	if (!key.startsWith('audit_')) return [text];
	return text
		.split(/(\{\w+\})/u)
		.filter((part) => part !== '')
		.map((part) => (part.startsWith('{') ? [part.slice(1, -1)] : part));
}

const catalog = (language: 'en' | 'hu') =>
	Object.fromEntries(Object.entries(T).map(([key, text]) => [idOf(key), compile(key, text[language])]));
const EN_MESSAGES = catalog('en');
const HU_MESSAGES = catalog('hu');
const SENTINEL_ID = idOf('tabLabel');

export function automationText(key: AutomationTextKey): string {
	return i18n._(idOf(key));
}

/** For upstream code that takes a descriptor. */
export function automationDescriptor(key: AutomationTextKey): MessageDescriptor {
	return {id: idOf(key)};
}

function install(): void {
	const locale = i18n.locale;
	if (!locale || Object.hasOwn(i18n.messages, SENTINEL_ID)) return;
	i18n.load(locale, locale === 'hu' || locale.startsWith('hu-') ? HU_MESSAGES : EN_MESSAGES);
}

i18n.on('change', install);
install();
