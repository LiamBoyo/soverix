// SPDX-License-Identifier: AGPL-3.0-or-later

/** The word filter part of the automation catalog, see AutomationMessages. */
export const WORD_FILTER_TEXTS = {
	wordsTitle: {en: 'Word filter', hu: 'Szófigyelő'},
	wordsCard: {
		en: 'Stops messages with words you do not allow, before they are sent.',
		hu: 'Még küldés előtt megállítja a nem engedélyezett szavakat tartalmazó üzeneteket.',
	},
	wordsDescription: {
		en: 'Checks new and edited messages. Tricks like f4sz, faaasz or s z a r are recognized too. Bots and webhooks are not checked. Pictures, names and post titles are not checked either.',
		hu: 'Az új és a szerkesztett üzeneteket ellenőrzi. Az olyan trükköket is felismeri, mint az f4sz, a faaasz vagy az s z a r. A botokat és a webhookokat nem ellenőrzi, ahogy a képeket, a neveket és a posztok címét sem.',
	},
	wordsEnable: {en: 'Turn on the word filter', hu: 'Szófigyelő bekapcsolása'},
	wordsDefaultAction: {en: 'What happens to a message with such a word', hu: 'Mi történjen az ilyen üzenettel'},
	wordsAction_block: {en: 'Block it', hu: 'Blokkolás'},
	wordsAction_warn: {en: 'Block it and warn the member', hu: 'Blokkolás és figyelmeztetés'},
	wordsAction_timeout: {en: 'Block it and time out the member', hu: 'Blokkolás és ideiglenes korlátozás'},
	wordsAction_log: {en: 'Only log it', hu: 'Csak naplózás'},
	wordsAction_default: {en: 'Default action', hu: 'Alapértelmezett intézkedés'},
	wordsSanctions: {en: 'Warnings and timeouts', hu: 'Figyelmeztetés és ideiglenes korlátozás'},
	wordsSanctionsNote: {
		en: 'Used by the words whose action is a warning or a timeout. The owner and administrators are never timed out, and a longer timeout is never shortened.',
		hu: 'Azokra a szavakra érvényes, amelyek intézkedése figyelmeztetés vagy ideiglenes korlátozás. A tulajdonost és az adminisztrátorokat a szűrő soha nem korlátozza, a már futó, hosszabb korlátozást pedig nem rövidíti le.',
	},
	wordsTimeoutLocked: {
		en: 'You need the permission to time out members to set timeouts here.',
		hu: 'Ideiglenes korlátozást csak az állíthat be, akinek a tagok ideiglenes korlátozásához is van joga.',
	},
	wordsTimeoutLength: {en: 'Length of a timeout', hu: 'Az ideiglenes korlátozás hossza'},
	wordsTimeoutDefault: {en: 'Default length', hu: 'Alapértelmezett hossz'},
	wordsEscalation: {en: 'Time out after several warnings', hu: 'Korlátozás több figyelmeztetés után'},
	wordsEscalationNote: {
		en: 'Whoever collects this many warnings within the time below is timed out. Then the counting starts again.',
		hu: 'Aki a megadott időn belül összegyűjt ennyi figyelmeztetést, ideiglenes korlátozást kap. Utána a számolás újraindul.',
	},
	wordsEscalationWarnings: {en: 'Number of warnings', hu: 'Figyelmeztetések száma'},
	wordsEscalationHours: {en: 'Within', hu: 'Ennyi időn belül'},
	wordsEscalationTimeout: {en: 'Then the timeout is', hu: 'Ekkor a korlátozás hossza'},
	wordsUnit_minute: {en: 'minute', hu: 'perc'},
	wordsUnit_minutes: {en: 'minutes', hu: 'perc'},
	wordsUnit_hour: {en: 'hour', hu: 'óra'},
	wordsUnit_hours: {en: 'hours', hu: 'óra'},
	wordsUnit_day: {en: 'day', hu: 'nap'},
	wordsUnit_days: {en: 'days', hu: 'nap'},
	wordsMode: {en: 'Match', hu: 'Egyezés'},
	wordsMode_word: {en: 'Whole word', hu: 'Pontos szó'},
	wordsMode_prefix: {en: 'Start of a word', hu: 'Szó eleje'},
	wordsMode_contains: {en: 'Part of a word', hu: 'Részszöveg'},
	wordsModeNote_word: {
		en: 'Only the word itself, without endings.',
		hu: 'Csak maga a szó, toldalék nélkül.',
	},
	wordsModeNote_prefix: {
		en: 'Every word that starts like this. Good for words with endings: kurv also finds kurvák.',
		hu: 'Minden szó, amely így kezdődik. Toldalékos szavakhoz jó: a kurv a kurvák szót is megtalálja.',
	},
	wordsModeNote_contains: {
		en: 'Anywhere inside a word. It easily stops harmless words too, try it out below.',
		hu: 'A szó belsejében is. Könnyen megállít ártatlan szavakat is, ezért próbáld ki lent.',
	},
	wordsAccents: {en: 'Accents matter', hu: 'Az ékezetek számítanak'},
	wordsAccentsNote: {
		en: 'Hungarian accented letters are letters of their own: szar does not stop szár. Turned off, they are the same.',
		hu: 'A magyar ékezetes betűk külön betűk: a szar nem állítja meg a szár szót. Kikapcsolva a kettő ugyanaz.',
	},
	wordsList: {en: 'Forbidden words', hu: 'Tiltott szavak'},
	wordsAdd: {en: 'Words to add', hu: 'Új szavak'},
	wordsAddPlaceholder: {
		en: 'One per line or separated by commas',
		hu: 'Soronként egy, vagy vesszővel elválasztva',
	},
	wordsAddButton: {en: 'Add to the list', hu: 'Hozzáadás a listához'},
	wordsAdded: {en: 'Added:', hu: 'Hozzáadva:'},
	wordsSkipped: {en: 'Already in the list:', hu: 'Már a listában volt:'},
	wordsRefused: {
		en: 'Too short for this match, too long, or no room in the list:',
		hu: 'Ehhez az egyezéshez túl rövid, túl hosszú, vagy nem fér a listába:',
	},
	wordsSearch: {en: 'Search in the list', hu: 'Keresés a listában'},
	wordsEmpty: {en: 'The list is empty.', hu: 'A lista üres.'},
	wordsNoResult: {en: 'No word matches the search.', hu: 'Nincs a keresésnek megfelelő szó.'},
	wordsMore: {en: 'Show more', hu: 'Továbbiak'},
	wordsRemove: {en: 'Remove', hu: 'Eltávolítás'},
	wordsAllowed: {en: 'Allowed words', hu: 'Engedélyezett szavak'},
	wordsAllowedNote: {
		en: 'These always go through, in exactly this spelling, even if a rule would stop them. For example: Scunthorpe.',
		hu: 'Ezek pontosan ebben az írásmódban mindig átmennek, akkor is, ha egy szabály megállítaná őket. Például: Scunthorpe.',
	},
	wordsExempt: {en: 'Exceptions', hu: 'Kivételek'},
	wordsExemptModerators: {en: 'Do not check moderators', hu: 'A moderátorok kivételek'},
	wordsExemptModeratorsNote: {
		en: 'Everyone who can manage messages or the community.',
		hu: 'Mindenki, aki üzeneteket vagy a közösséget kezelheti.',
	},
	wordsExemptRoles: {en: 'Exempt roles', hu: 'Kivétel rangok'},
	wordsExemptChannels: {en: 'Exempt channels and categories', hu: 'Kivétel csatornák és kategóriák'},
	wordsChooseRole: {en: 'Add a role', hu: 'Rang hozzáadása'},
	wordsChooseChannel: {en: 'Add a channel or category', hu: 'Csatorna vagy kategória hozzáadása'},
	wordsUnknown: {en: 'Deleted', hu: 'Törölt'},
	wordsLog: {en: 'Log channel', hu: 'Naplócsatorna'},
	wordsLogNote: {
		en: 'The Soverix system account writes here who, where, which rule and the word that broke it. The rest of the message is not stored.',
		hu: 'A Soverix rendszerfiók ide írja ki, hogy ki, hol, melyik szabállyal és melyik szóval akadt fenn. Az üzenet többi részét nem tároljuk.',
	},
	wordsLogFull: {en: 'Show the full word in the log', hu: 'Teljes szó megjelenítése a naplóban'},
	wordsLogFullNote: {
		en: 'Turned off, the log shows only k***a. The word stays masked too when @everyone can view the log channel, or when it is forbidden on the whole instance. The audit log always masks it.',
		hu: 'Kikapcsolva csak ennyi látszik: k***a. Akkor is kitakarva marad, ha a naplócsatornát az @everyone látja, vagy ha a szó az egész példányon tiltott. Az audit logban mindig kitakarjuk.',
	},
	wordsWarn_log_public_masked: {
		en: 'The words are masked in the log, because @everyone may view the log channel. To see the full words, take the permission to view the channel away from @everyone.',
		hu: 'A naplóban a szavak kitakarva jelennek meg, mert a naplócsatornát az @everyone láthatja. Ha a teljes szót szeretnéd látni, vedd el az @everyone rangtól a csatorna megtekintésének jogát.',
	},
	wordsWarn_log_missing: {
		en: 'Nothing is logged: the log channel was deleted. Choose another one.',
		hu: 'Nincs naplózás: a naplócsatornát törölték. Válassz másikat.',
	},
	wordsWarn_log_public: {
		en: 'Everyone can read the log channel, because @everyone may view it.',
		hu: 'A naplócsatornát mindenki olvashatja, mert az @everyone megtekintheti.',
	},
	wordsTestNote: {
		en: 'Would this text be stopped? The unsaved settings count too. Nothing is sent or stored.',
		hu: 'Fennakadna ez a szöveg? A még nem mentett beállítások is számítanak. Semmit nem küldünk el és nem tárolunk.',
	},
	wordsTestText: {en: 'Text to check', hu: 'Ellenőrizendő szöveg'},
	wordsTestButton: {en: 'Check', hu: 'Ellenőrzés'},
	wordsTestResult_block: {en: 'This message would be blocked.', hu: 'Ez az üzenet fennakadna.'},
	wordsTestResult_warn: {
		en: 'This message would be blocked, and the member would get a warning.',
		hu: 'Ez az üzenet fennakadna, és a tag figyelmeztetést kapna.',
	},
	wordsTestResult_timeout: {
		en: 'This message would be blocked, and the member would be timed out.',
		hu: 'Ez az üzenet fennakadna, és a tag ideiglenes korlátozást kapna.',
	},
	wordsTestResult_log: {
		en: 'This message would go out, and the log would mention it.',
		hu: 'Ez az üzenet kimenne, és bekerülne a naplóba.',
	},
	wordsTestResult_none: {en: 'This message would go out.', hu: 'Ez az üzenet kimenne.'},
	wordsTestAllowed: {en: 'An allowed word lets it through.', hu: 'Egy engedélyezett szó miatt megy át.'},
	wordsTestExempt: {
		en: 'Exceptions are not taken into account here.',
		hu: 'A kivételeket ez a próba nem veszi figyelembe.',
	},
	wordsTestRule: {en: 'Rule:', hu: 'Szabály:'},
	wordsTestForm: {en: 'Found in:', hu: 'Itt találta meg:'},
	wordsTestForms: {en: 'How the filter reads the text', hu: 'Így olvassa a szűrő a szöveget'},
	wordsForm_raw: {en: 'Text with symbols', hu: 'Szöveg jelekkel együtt'},
	wordsForm_plain: {en: 'Letters and digits', hu: 'Betűk és számok'},
	wordsForm_lookalike: {
		en: 'Look-alike letters replaced, formatting removed',
		hu: 'Hasonmás betűk cserélve, formázás nélkül',
	},
	wordsForm_leet: {en: 'Digits read as letters', hu: 'Számok betűként olvasva'},
	wordsForm_spaced: {en: 'Letters written apart joined', hu: 'Szétírt betűk összevonva'},
	wordsForm_repeat: {en: 'Repeated letters shortened to one', hu: 'Ismételt betűk egyre rövidítve'},
	wordsForm_repeat_double: {en: 'Repeated letters shortened to two', hu: 'Ismételt betűk kettőre rövidítve'},
	wordsBlocked: {
		en: 'Your message contains a forbidden expression, so it was not sent.',
		hu: 'Az üzeneted tiltott kifejezést tartalmaz, ezért nem lett elküldve.',
	},
	wordsBlockedEdit: {
		en: 'Your message contains a forbidden expression, so the change was not saved.',
		hu: 'Az üzeneted tiltott kifejezést tartalmaz, ezért a módosítás nem lett elmentve.',
	},
	wordsGotWarning: {en: 'You got a warning', hu: 'Figyelmeztetést kaptál'},
	wordsGotTimeout: {en: 'You are timed out. Length:', hu: 'Ideiglenes korlátozást kaptál. Hossza:'},
	wordsErrorTimeout: {
		en: 'You need the permission to time out members for this change, because the filter would time out members in more cases.',
		hu: 'Ehhez a módosításhoz a tagok ideiglenes korlátozásának joga is kell, mert a szűrő több esetben korlátozna tagokat.',
	},
	wordsErrorDisabled: {
		en: 'The word filter is turned off on this instance.',
		hu: 'A szófigyelő ki van kapcsolva ezen a példányon.',
	},
	wordsErrorEntry: {
		en: 'One of the words is too short for its match, or has nothing to look for. Part of a word and start of a word need three letters.',
		hu: 'Az egyik szó túl rövid az egyezéséhez, vagy nincs benne kereshető karakter. A részszöveghez és a szó elejéhez három betű kell.',
	},
	wordsErrorBlocked: {
		en: 'One of the new words is already forbidden on the whole instance, so it is not needed here. Remove it from the list, then save.',
		hu: 'Az egyik új szó az egész példányon tiltott, ezért itt nincs rá szükség. Vedd ki a listából, és mentsd újra.',
	},
	wordsErrorTestBlocked: {
		en: 'This text is forbidden on the whole instance, so it would be stopped without this filter too.',
		hu: 'Ez a szöveg az egész példányon tiltott, ezért ettől a szűrőtől függetlenül is fennakadna.',
	},
	wordsErrorExemption: {
		en: 'An exempt role or channel no longer exists.',
		hu: 'Az egyik kivétel rang vagy csatorna már nem létezik.',
	},
	wordsErrorLogChannel: {
		en: 'Choose a log channel: without one, a word that is only logged does nothing.',
		hu: 'Válassz naplócsatornát: nélküle a csak naplózott szavaknak nincs hatása.',
	},
	wordsErrorTooMany: {en: 'There are too many words in the list.', hu: 'Túl sok szó van a listában.'},
	audit_words_on: {en: 'Turned on the word filter', hu: 'Bekapcsolta a szófigyelőt'},
	audit_words_off: {en: 'Turned off the word filter', hu: 'Kikapcsolta a szófigyelőt'},
	audit_words_log_channel: {
		en: 'Set the word filter log channel to {channel}',
		hu: 'A szófigyelő naplócsatornája ez lett: {channel}',
	},
	audit_words_log_none: {en: 'Removed the word filter log channel', hu: 'Törölte a szófigyelő naplócsatornáját'},
	audit_words_full_on: {
		en: 'The word filter log shows the full words',
		hu: 'A szófigyelő naplójában a teljes szó látszik',
	},
	audit_words_full_off: {
		en: 'The word filter log masks the words',
		hu: 'A szófigyelő naplójában a szavak kitakarva látszanak',
	},
	audit_words_action_block: {
		en: 'The word filter blocks messages by default',
		hu: 'A szófigyelő alapból blokkolja az üzeneteket',
	},
	audit_words_action_log: {
		en: 'The word filter only logs messages by default',
		hu: 'A szófigyelő alapból csak naplózza az üzeneteket',
	},
	audit_words_action_warn: {
		en: 'The word filter blocks messages and warns the member by default',
		hu: 'A szófigyelő alapból blokkolja az üzeneteket, és figyelmezteti a tagot',
	},
	audit_words_action_timeout: {
		en: 'The word filter blocks messages and times out the member by default',
		hu: 'A szófigyelő alapból blokkolja az üzeneteket, és ideiglenesen korlátozza a tagot',
	},
	audit_words_timeout: {
		en: 'Set the timeout of the word filter to {length}',
		hu: 'A szófigyelő ideiglenes korlátozásának hossza ez lett: {length}',
	},
	audit_words_escalation_on: {
		en: 'The word filter times out members for {length} after {warnings} warnings within {window}',
		hu: 'A szófigyelő korlátozza a tagot: {warnings} figyelmeztetés, ennyi időn belül: {window}, a korlátozás hossza: {length}',
	},
	audit_words_escalation_off: {
		en: 'Turned off the timeout after several warnings in the word filter',
		hu: 'Kikapcsolta a szófigyelőben a több figyelmeztetés utáni korlátozást',
	},
	audit_words_accents_on: {en: 'Accents matter in the word filter', hu: 'A szófigyelőben számítanak az ékezetek'},
	audit_words_accents_off: {
		en: 'Accents do not matter in the word filter',
		hu: 'A szófigyelőben nem számítanak az ékezetek',
	},
	audit_words_moderators_on: {
		en: 'Made moderators exempt from the word filter',
		hu: 'A moderátorok kivételek lettek a szófigyelőben',
	},
	audit_words_moderators_off: {
		en: 'The word filter checks moderators too',
		hu: 'A szófigyelő a moderátorokat is ellenőrzi',
	},
	audit_words_roles: {
		en: 'Changed the exempt roles of the word filter ({count} now)',
		hu: 'Módosította a szófigyelő kivétel rangjait (most {count})',
	},
	audit_words_channels: {
		en: 'Changed the exempt channels of the word filter ({count} now)',
		hu: 'Módosította a szófigyelő kivétel csatornáit (most {count})',
	},
	audit_words_added: {en: 'Added forbidden words: {words}', hu: 'Tiltott szavakat vett fel: {words}'},
	audit_words_changed: {en: 'Changed forbidden words: {words}', hu: 'Tiltott szavakat módosított: {words}'},
	audit_words_removed: {en: 'Removed forbidden words: {words}', hu: 'Tiltott szavakat törölt: {words}'},
	audit_words_allowed: {
		en: 'Changed the allowed words of the word filter',
		hu: 'Módosította a szófigyelő engedélyezett szavait',
	},
} as const;
