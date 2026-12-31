// SPDX-License-Identifier: AGPL-3.0-or-later

import {i18n, type MessageDescriptor} from '@lingui/core';

/*
 * Strings of the applications. Like the other Soverix features they ship their own catalog with explicit ids instead of
 * the upstream .po files. Production has no runtime ICU compiler, so the only syntax is {value}.
 */
const T = {
	loading: {en: 'Loading…', hu: 'Betöltés…'},
	close: {en: 'Close', hu: 'Bezárás'},
	cancel: {en: 'Cancel', hu: 'Mégse'},
	retry: {en: 'Try again', hu: 'Újra'},
	back: {en: 'Back', hu: 'Vissza'},
	next: {en: 'Next', hu: 'Tovább'},
	apply: {en: 'Apply', hu: 'Jelentkezés'},

	// The form
	formTitle: {en: 'Application', hu: 'Jelentkezés'},
	accept: {en: 'I accept the rules', hu: 'Elfogadom a szabályzatot'},
	step_questions: {en: 'Questions', hu: 'Kérdések'},
	step_summary: {en: 'Check your answers', hu: 'Nézd át a válaszaidat'},
	questionsNote: {
		en: 'Never write down a password, and only tell what you want these people to know.',
		hu: 'Jelszót soha ne adj meg, és csak azt írd le, amit szívesen megosztasz.',
	},
	draftNote: {
		en: 'You can close this window: your answers stay on this device until you send them, for at most 30 days.',
		hu: 'Az ablakot bezárhatod: a válaszaid a beküldésig, de legfeljebb 30 napig megmaradnak ezen az eszközön.',
	},
	draftRestored: {
		en: 'These are the answers you wrote earlier on this device.',
		hu: 'Betöltöttük, amit korábban ezen az eszközön beírtál.',
	},
	required: {en: 'required', hu: 'kötelező'},
	clearChoice: {en: 'Clear the choice', hu: 'Választás törlése'},
	noAnswer: {en: 'No answer', hu: 'Nem válaszolt'},
	noOwnAnswer: {en: 'You did not answer this', hu: 'Erre nem válaszoltál'},
	edit: {en: 'Change the answers', hu: 'Válaszok módosítása'},
	send: {en: 'Send the application', hu: 'Jelentkezés beküldése'},
	problem_missing: {en: 'Answer this question.', hu: 'Erre a kérdésre válaszolni kell.'},
	problem_too_long: {en: 'This answer is too long.', hu: 'Ez a válasz túl hosszú.'},
	problem_not_an_option: {
		en: 'Choose from the options that are there now.',
		hu: 'Válassz a most látható lehetőségek közül.',
	},
	problem_too_many: {en: 'Choose only one.', hu: 'Csak egyet választhatsz.'},
	problems: {en: 'Some answers are missing or not right yet.', hu: 'Néhány válasz hiányzik, vagy még nem jó.'},
	changed: {
		en: 'The community changed the questions or the rules in the meantime. Look through them again, your answers are still here.',
		hu: 'A szerver időközben módosította a kérdéseket vagy a szabályzatot. Nézd át újra, a válaszaid megmaradtak.',
	},

	// Who reads it
	readersTitle: {en: 'Who can read your answers', hu: 'Ki olvashatja a válaszaidat'},
	readersOwner: {
		en: 'The owner and the administrators of the community',
		hu: 'A szerver tulajdonosa és adminisztrátorai',
	},
	readersRoles: {en: 'Members with these roles: {roles}', hu: 'Az ilyen rangú tagok: {roles}'},
	readersOne: {en: 'One more member chosen by the community', hu: 'Még egy külön kijelölt tag'},
	readersMany: {en: '{count} more members chosen by the community', hu: 'Még {count} külön kijelölt tag'},
	readersOperator: {
		en: 'Whoever runs this service can technically access them too.',
		hu: 'A szolgáltatás üzemeltetője technikailag szintén hozzáférhet.',
	},
	keptNote: {
		en: 'Your answers are deleted 30 days after a rejection, 90 days after you become a member, and right away if you withdraw the application.',
		hu: 'A válaszaid elutasítás után 30 nappal, belépés után 90 nappal, visszavonáskor pedig azonnal törlődnek.',
	},

	// Nobody can apply now
	pausedTitle: {en: 'No applications right now', hu: 'Most nem fogadnak jelentkezést'},
	paused_instance: {
		en: 'You can only join this community with an application, and applications are turned off everywhere for now. Try again later.',
		hu: 'Erre a szerverre csak jelentkezéssel lehet belépni, és a jelentkezés most mindenhol szünetel. Próbáld meg később.',
	},
	paused_raid: {
		en: 'The community protects itself from too many people joining at once. Try again later.',
		hu: 'A szerver most a tömeges belépések ellen védekezik. Próbáld meg később.',
	},
	paused_invites: {
		en: 'The community has paused joining. Try again later.',
		hu: 'A szerver szüneteltette a belépést. Próbáld meg később.',
	},
	paused_full: {
		en: 'Too many applications are waiting for an answer in this community. Try again later.',
		hu: 'Ezen a szerveren most túl sok jelentkezés vár elbírálásra. Próbáld meg később.',
	},

	// The state of an application
	status_open: {en: 'Waiting for an answer', hu: 'Elbírálásra vár'},
	status_approved: {en: 'Accepted, not joined yet', hu: 'Elfogadva, belépésre vár'},
	status_joined: {en: 'Accepted', hu: 'Elfogadva'},
	status_rejected: {en: 'Not accepted', hu: 'Elutasítva'},
	status_withdrawn: {en: 'Withdrawn', hu: 'Visszavonva'},
	status_expired: {en: 'Expired', hu: 'Lejárt'},
	status_closed: {en: 'Closed', hu: 'Lezárva'},
	title_open: {en: 'Your application is in', hu: 'Megkaptuk a jelentkezésedet'},
	title_approved: {en: 'Your application was accepted', hu: 'Elfogadták a jelentkezésedet'},
	title_joined: {en: 'You left this community', hu: 'Már nem vagy tagja a szervernek'},
	title_rejected: {en: 'Your application was not accepted', hu: 'A jelentkezésedet nem fogadták el'},
	title_withdrawn: {en: 'You withdrew your application', hu: 'Visszavontad a jelentkezésedet'},
	title_expired: {en: 'Your application has expired', hu: 'A jelentkezésed lejárt'},
	title_closed: {en: 'Your application was closed', hu: 'A jelentkezésed lezárult'},
	about_open: {
		en: 'You become a member as soon as the community accepts it. If nobody decides by {date}, it is closed and your answers are deleted.',
		hu: 'Amint elfogadják, a szerver tagja leszel. Ha {date} napjáig senki nem dönt, lezárul, és a válaszaid törlődnek.',
	},
	about_approved: {
		en: 'You could not be added automatically. You can join yourself until {date}.',
		hu: 'Az automatikus beléptetés nem sikerült. {date} napjáig te magad is beléphetsz.',
	},
	about_joined: {
		en: 'Your earlier application was accepted, but you are not a member any more. To come back, apply again.',
		hu: 'A korábbi jelentkezésedet elfogadták, de már nem vagy tag. Ha vissza szeretnél térni, jelentkezz újra.',
	},
	about_rejected: {
		en: 'The community did not give a reason that you could see.',
		hu: 'A szerver nem osztott meg veled indokot.',
	},
	about_withdrawn: {en: 'Your answers have been deleted.', hu: 'A válaszaid törlődtek.'},
	about_expired: {
		en: 'It was not used or answered in time, and your answers have been deleted.',
		hu: 'Nem döntöttek róla, vagy nem léptél be időben. A válaszaid törlődtek.',
	},
	about_closed: {
		en: 'The community stopped taking applications, and your answers have been deleted.',
		hu: 'A szerver már nem fogad jelentkezést. A válaszaid törlődtek.',
	},
	reason: {en: 'Reason: {reason}', hu: 'Indok: {reason}'},
	memberTitle: {en: 'You are already a member', hu: 'Már tag vagy'},
	openCommunity: {en: 'Open the community', hu: 'Szerver megnyitása'},
	join: {en: 'Join', hu: 'Belépés'},
	reapply: {en: 'Apply again', hu: 'Újra jelentkezem'},
	reapplyAt: {en: 'You can apply again from {date}.', hu: 'Újra jelentkezhetsz ekkortól: {date}'},
	yourAnswers: {en: 'What you wrote', hu: 'Amit beküldtél'},
	sentAt: {en: 'Sent: {date}', hu: 'Beküldve: {date}'},
	withdraw: {en: 'Withdraw', hu: 'Visszavonás'},
	withdrawTitle: {en: 'Withdraw the application?', hu: 'Visszavonod a jelentkezést?'},
	withdrawText: {
		en: 'Your answers are deleted right away. You can apply again after one hour.',
		hu: 'A válaszaid azonnal törlődnek. Egy óra múlva jelentkezhetsz újra.',
	},

	// My applications
	mine: {en: 'My applications', hu: 'Jelentkezéseim'},
	mineEmpty: {en: 'You have no applications.', hu: 'Nincs jelentkezésed.'},
	offer: {en: 'Not sent yet', hu: 'Még nem küldted el'},
	dropOffer: {en: 'Remove from the list', hu: 'Levétel a listáról'},

	// Errors
	errorGeneric: {en: 'Something went wrong. Try again in a moment.', hu: 'Valami nem sikerült. Próbáld újra.'},
	errorTooFast: {en: 'Too many tries. Wait a little.', hu: 'Túl sok próbálkozás. Várj egy kicsit.'},
	errorBlocked: {
		en: 'Something in the text is not allowed on this instance.',
		hu: 'A szövegben olyasmi van, ami ezen a szolgáltatáson nem engedett.',
	},
	errorDisabled: {en: 'Applications are turned off for now.', hu: 'A jelentkezés most ki van kapcsolva.'},
	errorUnavailable: {
		en: 'There is no application form for you here. The invite may have expired, or this community does not take applications.',
		hu: 'Itt most nincs elérhető jelentkezési űrlap. Lehet, hogy lejárt a meghívó, vagy a szerver nem fogad jelentkezést.',
	},
	errorTooManyOpen: {
		en: 'You already have 10 applications waiting. Wait for an answer, or withdraw one.',
		hu: 'Már 10 jelentkezésed vár elbírálásra. Várj a döntésre, vagy vonj vissza egyet.',
	},
	errorTooEarly: {en: 'You cannot apply here again yet.', hu: 'Még nem jelentkezhetsz újra.'},
	errorUnknown: {en: 'This application does not exist any more.', hu: 'Ez a jelentkezés már nem létezik.'},
	errorDecided: {en: 'This application is not open any more.', hu: 'Ez a jelentkezés már lezárult.'},
	errorBanned: {en: 'You are banned from this community.', hu: 'Erről a szerverről ki vagy tiltva.'},
	errorLimited: {
		en: 'Your account is limited right now, so you cannot apply.',
		hu: 'A fiókod most korlátozva van, ezért nem jelentkezhetsz.',
	},
	errorAge: {en: 'This community is for adults only.', hu: 'Ez a szerver csak felnőtteknek szól.'},
	errorGuildLimit: {
		en: 'You are in the maximum number of communities. Leave one, then join.',
		hu: 'Elérted a szerverek megengedett számát. Lépj ki egyből, és utána lépj be ide.',
	},
	errorGuildFull: {
		en: 'The community has no more room right now. Try again later.',
		hu: 'A szerver most megtelt. Próbáld meg később.',
	},
} as const;

export type ApplicationTextKey = keyof typeof T;

const idOf = (key: string) => `soverix.applications.${key}`;

const compile = (text: string): Array<string | [string]> =>
	text
		.split(/(\{\w+\})/u)
		.filter((part) => part !== '')
		.map((part) => (part.startsWith('{') ? [part.slice(1, -1)] : part));

const catalog = (language: 'en' | 'hu') =>
	Object.fromEntries(Object.entries(T).map(([key, text]) => [idOf(key), compile(text[language])]));
const EN_MESSAGES = catalog('en');
const HU_MESSAGES = catalog('hu');
const SENTINEL_ID = idOf('formTitle');

export function applicationText(key: ApplicationTextKey, values?: Record<string, string | number>): string {
	return i18n._(idOf(key), values);
}

/** For upstream code that takes a descriptor. */
export function applicationDescriptor(key: ApplicationTextKey): MessageDescriptor {
	return {id: idOf(key)};
}

function install(): void {
	const locale = i18n.locale;
	if (!locale || Object.hasOwn(i18n.messages, SENTINEL_ID)) return;
	i18n.load(locale, locale === 'hu' || locale.startsWith('hu-') ? HU_MESSAGES : EN_MESSAGES);
}

i18n.on('change', install);
install();
