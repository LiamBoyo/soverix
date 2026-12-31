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

	// Deciding
	navLabel: {en: 'Applications', hu: 'Jelentkezések'},
	navSelected: {en: 'Applications (selected)', hu: 'Jelentkezések (kiválasztva)'},
	list_open: {en: 'Waiting', hu: 'Elbírálásra vár'},
	list_accepted: {en: 'Accepted', hu: 'Elfogadva'},
	list_rejected: {en: 'Not accepted', hu: 'Elutasítva'},
	empty_open: {en: 'No application is waiting for a decision.', hu: 'Nincs elbírálásra váró jelentkezés.'},
	empty_accepted: {en: 'There is no accepted application.', hu: 'Nincs elfogadott jelentkezés.'},
	empty_rejected: {en: 'There is no rejected application.', hu: 'Nincs elutasított jelentkezés.'},
	reviewPrivacy: {
		en: 'These answers are private. Do not share them with anybody who cannot open this page.',
		hu: 'A válaszok bizalmasak. Ne add tovább olyannak, aki ezt az oldalt nem nyithatja meg.',
	},
	reviewSince: {
		en: 'You can see closed applications from {date}, when you became a reviewer.',
		hu: 'A lezárt jelentkezéseket {date} óta látod, akkor lettél bíráló.',
	},
	reviewDenied: {
		en: 'You cannot read the applications of this community.',
		hu: 'Ennek a szervernek a jelentkezéseit nem olvashatod.',
	},
	loadMore: {en: 'Show more', hu: 'Továbbiak'},
	reload: {en: 'Reload', hu: 'Frissítés'},
	deletedUser: {en: 'Deleted account', hu: 'Törölt fiók'},
	accountSince: {en: 'Account created: {date}', hu: 'Fiók létrehozva: {date}'},
	attempt: {en: 'Application number {count}', hu: '{count}. jelentkezése'},
	openUntil: {en: 'Closes by itself: {date}', hu: 'Magától lezárul: {date}'},
	joinUntil: {en: 'Can join until: {date}', hu: 'Eddig léphet be: {date}'},
	decidedBy: {en: 'Decided by {name}, {date}', hu: 'Elbírálta: {name}, {date}'},
	decidedNobody: {en: 'Accepted when applications were turned off, {date}', hu: 'Kikapcsoláskor elfogadva, {date}'},
	reasonShared: {en: 'The applicant can see it.', hu: 'A jelentkező is látja.'},
	reasonPrivate: {
		en: 'The applicant does not see it here, but it is in the export of their data.',
		hu: 'A jelentkező itt nem látja, de az adatexportjában benne van.',
	},
	answersGone: {en: 'The answers have been deleted.', hu: 'A válaszok törlődtek.'},
	bannedNow: {
		en: 'They have been banned from this community since. Lift the ban to accept them, or reject the application.',
		hu: 'Időközben kitiltották erről a szerverről. Az elfogadáshoz oldd fel a kitiltást, vagy utasítsd el a jelentkezést.',
	},
	acceptAction: {en: 'Accept', hu: 'Elfogadás'},
	rejectAction: {en: 'Reject', hu: 'Elutasítás'},
	banAction: {en: 'Reject and ban', hu: 'Elutasítás és kitiltás'},
	decideFor: {en: '{action}: {name}', hu: '{action}: {name}'},
	rejectText: {
		en: 'They are told that the application was not accepted. They are not told who decided.',
		hu: 'Értesítést kap arról, hogy a jelentkezését nem fogadták el. Azt nem tudja meg, ki döntött.',
	},
	banText: {
		en: 'The application is rejected, and they are banned from the community, so they cannot apply again.',
		hu: 'A jelentkezés elutasítva zárul, a jelentkezőt pedig kitiltod a szerverről, így újra sem jelentkezhet.',
	},
	reasonLabel: {en: 'Reason (not required)', hu: 'Indok (nem kötelező)'},
	shareReason: {en: 'Show the reason to the applicant', hu: 'Az indokot a jelentkező is lássa'},
	shareReasonNote: {
		en: 'Even when it is off, they get the reason if they ask for their data.',
		hu: 'Kikapcsolva is megkapja az indokot, ha kikéri az adatait.',
	},
	done_joined: {en: '{name} is a member now.', hu: '{name} mostantól tag.'},
	done_rejected: {en: 'The application of {name} was rejected.', hu: '{name} jelentkezése elutasítva.'},
	done_banned: {en: '{name} was rejected and banned.', hu: '{name} jelentkezése elutasítva, a jelentkező kitiltva.'},
	ban_failed: {
		en: 'The application of {name} was rejected, but the ban did not work. Try it in the settings of the community.',
		hu: '{name} jelentkezése elutasítva, de a kitiltás nem sikerült. Próbáld meg a szerver beállításaiban.',
	},
	join_guild_limit: {
		en: '{name} was accepted, but is in the maximum number of communities. They were told, and can join as soon as they leave one.',
		hu: '{name} elfogadva, de elérte a szerverek megengedett számát, ezért még nem tag. Értesítést kapott, és belép, ha máshonnan kilépett.',
	},
	join_guild_full: {
		en: '{name} was accepted, but the community is full. They can join when there is room.',
		hu: '{name} elfogadva, de a szerver megtelt. Akkor léphet be, ha lesz hely.',
	},
	join_account: {
		en: '{name} was accepted, but cannot join with their account yet. They were told, and can join later.',
		hu: '{name} elfogadva, de a fiókjával most nem léphet be. Értesítést kapott, később beléphet.',
	},
	join_other: {
		en: '{name} was accepted, but could not be added. They were told, and can join on their own.',
		hu: '{name} elfogadva, de a beléptetés nem sikerült. Értesítést kapott, és maga is beléphet.',
	},
	errorAlready: {
		en: 'Somebody has already decided about this application, or it was withdrawn. The list is up to date again.',
		hu: 'Erről a jelentkezésről közben már döntöttek, vagy visszavonták. A lista frissült.',
	},
	errorApplicantBanned: {
		en: 'The applicant has been banned from the community since. Lift the ban first, or reject the application.',
		hu: 'A jelentkezőt közben kitiltották a szerverről. Előbb oldd fel a kitiltást, vagy utasítsd el a jelentkezést.',
	},
	errorApplicantGone: {
		en: 'The applicant has deleted their account, so they cannot become a member.',
		hu: 'A jelentkező közben törölte a fiókját, ezért nem lehet tag.',
	},
	errorPermission: {en: 'You have no permission for this.', hu: 'Ehhez nincs jogod.'},

	// Settings
	tabLabel: {en: 'Applications', hu: 'Felvételi'},
	tabDescription: {
		en: 'Before joining, with an application. Whoever wants to join answers your questions first, and becomes a member when a reviewer accepts them. It covers every way in: invites, the custom link and discovery.',
		hu: 'Belépés előtt, jelentkezéssel. Aki be szeretne lépni, előbb válaszol a kérdéseidre, és akkor lesz tag, ha egy bíráló elfogadja. Minden belépési útra érvényes: meghívóra, egyéni linkre és a felfedezésre is.',
	},
	// Only while that tab is there
	tabOnboarding: {
		en: 'You can set what new members see after joining on the Onboarding tab.',
		hu: 'Azt, hogy mit látnak az új tagok a belépés után, a Beléptetés fülön állíthatod be.',
	},
	enable: {en: 'Joining needs an application', hu: 'Belépés csak jelentkezéssel'},
	enableHint: {
		en: 'Nothing changes for the members you already have. Existing invites lead to the form.',
		hu: 'A mostani tagokat nem érinti. A meglévő meghívók az űrlapra vezetnek.',
	},
	unavailable: {
		en: 'Applications are turned off on this instance for now. Communities that need one stay closed until then, and nobody can apply.',
		hu: 'A jelentkezés most az egész szolgáltatáson ki van kapcsolva. A felvételis szerverek addig zárva maradnak, és senki nem tud jelentkezni.',
	},
	warn_channel_public: {
		en: 'Everybody can see the channel where new applications are announced, so everybody learns who applied. Choose a channel that only reviewers see.',
		hu: 'Az értesítő csatornát mindenki látja, így mindenki megtudja, ki jelentkezett. Válassz olyat, amit csak a bírálók látnak.',
	},
	warn_channel_missing: {
		en: 'The channel for new applications does not exist any more, or no message can be sent there.',
		hu: 'Az értesítő csatorna már nem létezik, vagy oda nem lehet üzenetet küldeni.',
	},
	warn_preview_on: {
		en: 'The preview of this community is on: anybody with an invite can read the channels that @everyone sees, without an application. You can turn it off under Overview.',
		hu: 'Az előnézet be van kapcsolva: akinek van meghívója, jelentkezés nélkül is elolvashatja azokat a csatornákat, amelyeket az @everyone lát. Az Áttekintés fülön kapcsolhatod ki.',
	},
	warn_auto_join: {
		en: 'New accounts of this instance are sent to this community, so each of them is asked to apply.',
		hu: 'Az új fiókokat a szolgáltatás ide irányítja, így mindegyiküknek jelentkeznie kell.',
	},
	warn_no_rules: {
		en: 'There are no rules to accept. You can write them on the Onboarding tab, and the form shows them.',
		hu: 'Nincs elfogadandó szabályzat. A Beléptetés fülön írhatod meg, és az űrlapon is megjelenik.',
	},
	previewOffNote: {
		en: 'Without the preview, applicants see only the introduction, the rules and the questions.',
		hu: 'Előnézet nélkül a jelentkező csak a bemutatkozást, a szabályzatot és a kérdéseket látja.',
	},
	previewWarning: {
		en: 'This community takes members by application. With the preview, anybody with an invite can read the open channels without one.',
		hu: 'Erre a szerverre jelentkezni kell. Előnézettel viszont a meghívóval érkezők jelentkezés nélkül is elolvashatják a nyilvános csatornákat.',
	},
	questionsTitle: {en: 'Questions', hu: 'Kérdések'},
	questionsHint: {
		en: 'At most {max}. The introduction and the rules of the Onboarding tab come before them. An application that was sent keeps the questions it was sent with.',
		hu: 'Legfeljebb {max}. Előttük a Beléptetés fül bemutatkozása és szabályzata jelenik meg. A már beküldött jelentkezés az akkori kérdésekkel marad meg.',
	},
	addQuestion: {en: 'Add a question', hu: 'Kérdés hozzáadása'},
	questionName: {en: 'Question {number}', hu: '{number}. kérdés'},
	questionText: {en: 'Question', hu: 'Kérdés'},
	questionType: {en: 'Answer', hu: 'Válasz'},
	type_short: {en: 'Short text', hu: 'Rövid szöveg'},
	type_long: {en: 'Long text', hu: 'Hosszú szöveg'},
	type_single: {en: 'One choice', hu: 'Egy választás'},
	type_multiple: {en: 'Several choices', hu: 'Több választás'},
	questionRequired: {en: 'An answer is required', hu: 'Kötelező válaszolni'},
	options: {en: 'Options, one in each line', hu: 'Lehetőségek, soronként egy'},
	questionSensitive: {
		en: 'This seems to ask for a password or for sensitive data. Only ask for what you need for the decision. Nobody may ask for a password.',
		hu: 'Ez a kérdés jelszóra vagy érzékeny adatra vonatkozhat. Csak olyat kérdezz, ami a döntéshez kell. Jelszót senki nem kérhet.',
	},
	q_text: {en: 'Write the question.', hu: 'Írd be a kérdést.'},
	q_options: {en: 'Give 2 to 10 different options.', hu: 'Adj meg 2–10 különböző lehetőséget.'},
	q_option_long: {
		en: 'An option can have at most {max} characters.',
		hu: 'Egy lehetőség legfeljebb {max} karakter lehet.',
	},
	q_none: {en: 'Add at least one question to turn it on.', hu: 'A bekapcsoláshoz legalább egy kérdés kell.'},
	fixProblems: {en: 'Something is still missing above.', hu: 'Fent még hiányzik valami.'},
	reviewersTitle: {en: 'Reviewers', hu: 'Bírálók'},
	reviewersHint: {
		en: 'The owner and the administrators can always decide. Everybody you add can read what applicants write, open applications included. Closed ones only from the day they were added.',
		hu: 'A tulajdonos és az adminisztrátorok mindig dönthetnek. Akit hozzáadsz, elolvashatja a jelentkezők válaszait, a most nyitottakat is. A lezártakat csak a hozzáadása napjától.',
	},
	reviewersVisible: {
		en: 'Applicants see the names of these roles and how many members you chose one by one, but no names of people.',
		hu: 'A jelentkezők a rangok nevét és a külön kijelölt tagok számát látják, a nevüket nem.',
	},
	reviewersLocked: {
		en: 'Only the owner and the administrators can change the reviewers.',
		hu: 'A bírálókat csak a tulajdonos és az adminisztrátorok módosíthatják.',
	},
	reviewerRoles: {en: 'Roles', hu: 'Rangok'},
	reviewerMembers: {en: 'Members', hu: 'Tagok'},
	chooseRole: {en: 'Choose a role', hu: 'Válassz rangot'},
	chooseMember: {en: 'Search for a member', hu: 'Tag keresése'},
	unknownRole: {en: 'Deleted role', hu: 'Törölt rang'},
	moreTitle: {en: 'More', hu: 'További beállítások'},
	cooldown: {en: 'Applying again after a rejection', hu: 'Újrajelentkezés elutasítás után'},
	cooldown_0: {en: 'Right away', hu: 'Azonnal'},
	cooldown_one: {en: 'After 1 day', hu: '1 nap múlva'},
	cooldown_days: {en: 'After {days} days', hu: '{days} nap múlva'},
	channel: {en: 'Channel for new applications', hu: 'Értesítő csatorna új jelentkezéskor'},
	channelHint: {
		en: 'A message there tells who applied, without the answers.',
		hu: 'Ide kerül üzenet arról, ki jelentkezett. A válaszok nincsenek benne.',
	},
	channelNone: {en: 'No message', hu: 'Nincs értesítés'},
	openPage: {en: 'Open the applications ({count})', hu: 'Jelentkezések megnyitása ({count})'},
	save: {en: 'Save', hu: 'Mentés'},
	reset: {en: 'Undo changes', hu: 'Változtatások elvetése'},
	saved: {en: 'Saved', hu: 'Elmentve'},
	leftoversTitle: {en: 'What should happen to the open applications?', hu: 'Mi legyen a nyitott jelentkezésekkel?'},
	leftoversText: {
		en: 'Waiting for a decision: {count}. After this, anybody with an invite can join without an application.',
		hu: 'Elbírálásra vár: {count}. Ezután bárki beléphet meghívóval, jelentkezés nélkül.',
	},
	leftover_keep: {en: 'Keep them', hu: 'Maradjanak nyitva'},
	leftover_keep_desc: {
		en: 'The reviewers can still decide about them.',
		hu: 'A bírálók továbbra is dönthetnek róluk.',
	},
	leftover_accept: {en: 'Accept all of them', hu: 'Mindet fogadjuk el'},
	leftover_accept_desc: {en: 'Everybody who applied becomes a member.', hu: 'Minden jelentkező tag lesz.'},
	leftover_close: {en: 'Close them', hu: 'Zárjuk le mindet'},
	leftover_close_desc: {
		en: 'The answers are deleted, and the applicants are told.',
		hu: 'A válaszok törlődnek, a jelentkezők értesítést kapnak.',
	},
	turnOff: {en: 'Turn off', hu: 'Kikapcsolás'},
	errorReviewer: {
		en: 'One of the reviewers is not a member any more, or the role does not exist. Remove them and save again.',
		hu: 'Az egyik bíráló már nem tag, vagy a rang nem létezik. Vedd ki, és mentsd újra.',
	},
	errorChannel: {
		en: 'No message can be sent to this channel. Choose another one.',
		hu: 'Ebbe a csatornába nem lehet értesítést küldeni. Válassz másikat.',
	},
	errorSingle: {
		en: 'Every account of this instance joins this community, so it cannot ask for an application.',
		hu: 'Ennek a szervernek a szolgáltatás minden fiókja tagja, ezért itt nem kérhető jelentkezés.',
	},
	errorOpenLeft: {
		en: 'A new application came in the meantime. Decide what happens to the open ones, and save again.',
		hu: 'Közben új jelentkezés érkezett. Válaszd ki, mi legyen a nyitottakkal, és mentsd újra.',
	},

	// Audit log
	audit_on: {en: 'Joining needs an application from now on', hu: 'Mostantól csak jelentkezéssel lehet belépni'},
	audit_off: {en: 'Joining needs no application any more', hu: 'Már nem kell jelentkezés a belépéshez'},
	audit_questions: {en: 'Changed the questions of the application', hu: 'Módosította a jelentkezés kérdéseit'},
	audit_reviewers: {en: 'Changed the reviewers of the applications', hu: 'Módosította a jelentkezések bírálóit'},
	audit_cooldown: {
		en: 'Applying again after a rejection: {days} days',
		hu: 'Újrajelentkezés elutasítás után: {days} nap',
	},
	audit_channel: {
		en: 'New applications are announced in {channel}',
		hu: 'Új jelentkezések értesítő csatornája: {channel}',
	},
	audit_channel_none: {
		en: 'New applications are not announced any more',
		hu: 'Új jelentkezésről már nem megy értesítés',
	},
	audit_leftovers_keep: {en: 'Kept the open applications', hu: 'A nyitott jelentkezéseket megtartotta'},
	audit_leftovers_accept: {en: 'Accepted every open application', hu: 'Minden nyitott jelentkezést elfogadott'},
	audit_leftovers_close: {en: 'Closed every open application', hu: 'Minden nyitott jelentkezést lezárt'},
	audit_accept: {en: '{actor} accepted the application of {target}', hu: '{actor} elfogadta {target} jelentkezését'},
	audit_reject: {en: '{actor} rejected the application of {target}', hu: '{actor} elutasította {target} jelentkezését'},
	audit_ban: {
		en: '{actor} rejected the application of {target} and banned them',
		hu: '{actor} elutasította {target} jelentkezését, és kitiltotta',
	},
	audit_accept_row: {en: 'The application was accepted', hu: 'A jelentkezés elfogadva'},
	audit_reject_row: {en: 'The application was rejected', hu: 'A jelentkezés elutasítva'},
	audit_ban_row: {en: 'The application was rejected, with a ban', hu: 'A jelentkezés elutasítva, kitiltással'},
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
