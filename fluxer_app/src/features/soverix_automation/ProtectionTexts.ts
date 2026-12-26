// SPDX-License-Identifier: AGPL-3.0-or-later

/** The message protection part of the automation catalog, see AutomationMessages. */
export const PROTECTION_TEXTS = {
	protectionTitle: {en: 'Message protection', hu: 'Üzenetvédelem'},
	protectionCard: {
		en: 'Stops spam, mass mentions and unwanted links, before they are sent.',
		hu: 'Még küldés előtt megállítja a spamet, a tömeges említést és a nem kívánt linkeket.',
	},
	protectionDescription: {
		en: 'Every rule has a switch and an action of its own. Links are checked in edited messages too. Bots and webhooks are not checked.',
		hu: 'Minden szabálynak saját kapcsolója és intézkedése van. A linkeket a szerkesztett üzenetekben is ellenőrzi. A botokat és a webhookokat nem ellenőrzi.',
	},
	protectionEnable: {en: 'Turn on the message protection', hu: 'Üzenetvédelem bekapcsolása'},
	protectionAction: {en: 'What happens to such a message', hu: 'Mi történjen az ilyen üzenettel'},
	protectionSpam: {en: 'Spam', hu: 'Spam'},
	protectionSpamNote: {
		en: 'One wave is one warning: when somebody goes on within 60 seconds, the rest of their messages is blocked without another warning. The log has one entry with the number of messages, about a minute later.',
		hu: 'Egy hullám egy figyelmeztetés: ha valaki 60 másodpercen belül folytatja, a többi üzenetét újabb figyelmeztetés nélkül blokkolja. A naplóba egyetlen bejegyzés kerül az üzenetek számával, körülbelül egy perc múlva.',
	},
	protectionLinks: {en: 'Links', hu: 'Linkek'},
	protectionRule_flood: {en: 'Too many messages', hu: 'Üzenetözön'},
	protectionNote_flood: {
		en: 'One member sends many messages in a short time. Every channel of the community counts together, and so does every kind of message: emojis, pictures and stickers too.',
		hu: 'Egy tag rövid idő alatt sok üzenetet küld. A közösség összes csatornája együtt számít, és mindenféle üzenet: az emoji, a kép és a matrica is.',
	},
	protectionRule_repeat: {en: 'Repeated message', hu: 'Ismételt üzenet'},
	protectionNote_repeat: {
		en: 'One member sends the same text again and again, in any channel. Upper case and extra spaces make no difference. Messages with only emojis, pictures, files or stickers are never a repetition, only the rule above limits them. When a picture has a text, the text counts.',
		hu: 'Egy tag ugyanazt a szöveget küldi újra és újra, bármelyik csatornában. A nagybetű és a plusz szóköz nem számít különbségnek. A csak emojiból, képből, fájlból vagy matricából álló üzenet soha nem számít ismétlésnek, azt csak a fenti szabály korlátozza. Ha a képhez szöveg is tartozik, a szöveg számít.',
	},
	protectionRule_mentions: {en: 'Mass mentions', hu: 'Tömeges említés'},
	protectionNote_mentions: {
		en: 'One message mentions many different members and roles.',
		hu: 'Egyetlen üzenet sok különböző tagot és rangot említ.',
	},
	protectionRule_invites: {en: 'Invites to other communities', hu: 'Más közösségek meghívói'},
	protectionNote_invites: {
		en: 'Soverix, Fluxer and Discord invites. The invites of this community always go through.',
		hu: 'Soverix-, Fluxer- és Discord-meghívók. Ennek a közösségnek a meghívói mindig átmennek.',
	},
	protectionRule_pages: {en: 'Links to other sites', hu: 'Linkek más oldalakra'},
	protectionNote_pages: {
		en: 'Stops the sites you forbid, or every site you do not allow.',
		hu: 'Megállítja a tiltott oldalakat, vagy minden olyat, amit nem engedélyeztél.',
	},
	protection_flood_messages: {en: 'Stops this message', hu: 'Ennyedik üzenettől állítja meg'},
	protection_flood_seconds: {en: 'Within seconds', hu: 'Ennyi másodpercen belül'},
	protection_repeat_count: {en: 'Stops this repetition', hu: 'Ennyedik azonos üzenettől állítja meg'},
	protection_repeat_seconds: {en: 'Within seconds', hu: 'Ennyi másodpercen belül'},
	protection_repeat_min_length: {
		en: 'Shorter texts do not count (characters)',
		hu: 'Az ennél rövidebb szöveg nem számít (karakter)',
	},
	protection_mentions_max: {en: 'Most mentions in one message', hu: 'Legfeljebb ennyi említés egy üzenetben'},
	protectionPartners: {en: 'Partner communities', hu: 'Partnerszerverek'},
	protectionPartnersNote: {
		en: 'Their invites go through. Enter an invite link. For a Soverix community every invite of it is allowed, for Fluxer and Discord only this one.',
		hu: 'Az ő meghívóik átmennek. Egy meghívólinket adj meg. Soverix-közösségnél az összes meghívójuk engedélyezett lesz, Fluxernél és Discordnál csak ez az egy.',
	},
	protectionMode: {en: 'Which sites are stopped', hu: 'Melyik oldalakat állítsa meg'},
	protectionMode_blocklist: {en: 'Only the forbidden sites', hu: 'Csak a tiltott oldalakat'},
	protectionMode_allowlist: {
		en: 'Everything but the allowed sites',
		hu: 'Mindent, az engedélyezett oldalak kivételével',
	},
	protectionBlocked: {en: 'Forbidden sites', hu: 'Tiltott oldalak'},
	protectionBlockedNote: {
		en: 'Subdomains are included: example.com also stops shop.example.com, but not badexample.com. Look-alike letters are recognized.',
		hu: 'Az aldomainekre is érvényes: a pelda.hu a bolt.pelda.hu oldalt is megállítja, a rosszpelda.hu oldalt nem. A hasonmás betűket is felismeri.',
	},
	protectionAllowed: {en: 'Allowed sites', hu: 'Engedélyezett oldalak'},
	protectionAllowedNote: {
		en: 'Subdomains are included. Soverix links and the built-in GIF search always go through. Invites on soverix.gg still follow the invite rule.',
		hu: 'Az aldomainekre is érvényes. A Soverix-linkek és a beépített GIF-kereső mindig átmennek. A soverix.gg meghívóira ettől még a meghívó-szabály érvényes.',
	},
	protectionRefused: {en: 'Too long, or no room in the list:', hu: 'Túl hosszú, vagy nem fér a listába:'},
	protectionSanctionsNote: {
		en: 'Used by the rules whose action is a warning or a timeout. The owner and administrators are never timed out, and a longer timeout is never shortened.',
		hu: 'Azokra a szabályokra érvényes, amelyek intézkedése figyelmeztetés vagy ideiglenes korlátozás. A tulajdonost és az adminisztrátorokat soha nem korlátozza, a már futó, hosszabb korlátozást pedig nem rövidíti le.',
	},
	protectionEscalationFixed: {
		en: 'Several warnings lead to a timeout. This can be changed when the word filter is available.',
		hu: 'Több figyelmeztetés korlátozást von maga után. Ezt akkor lehet módosítani, ha a szófigyelő is elérhető.',
	},
	protectionEscalationOff: {
		en: 'Warnings alone do not lead to a timeout. This can be changed when the word filter is available.',
		hu: 'A figyelmeztetések önmagukban nem járnak korlátozással. Ezt akkor lehet módosítani, ha a szófigyelő is elérhető.',
	},
	protectionLogNote: {
		en: 'The Soverix system account writes here who, where and which rule, and the address of the stopped site. The text of the message is not stored.',
		hu: 'A Soverix rendszerfiók ide írja ki, hogy ki, hol és melyik szabályon akadt fenn, linknél az oldal címével. Az üzenet szövegét nem tároljuk.',
	},
	protectionWarn_log_public: {
		en: 'Everyone can read the log channel, because @everyone may view it. The addresses of the stopped sites are left out.',
		hu: 'A naplócsatornát mindenki olvashatja, mert az @everyone megtekintheti. A megállított oldalak címe ezért kimarad belőle.',
	},
	protectionTestNote: {
		en: 'Would the links in this text be stopped? The unsaved settings count too. Nothing is sent or stored. The spam rules are not checked here.',
		hu: 'Fennakadnának ennek a szövegnek a linkjei? A még nem mentett beállítások is számítanak. Semmit nem küldünk el és nem tárolunk. A spamszabályokat ez a próba nem nézi.',
	},
	protectionTestText: {en: 'Text with links', hu: 'Szöveg linkekkel'},
	protectionTestNoLink: {en: 'There is no link in it.', hu: 'Nincs benne link.'},
	protectionReason_own: {en: 'invite of this community, goes through', hu: 'ennek a közösségnek a meghívója, átmegy'},
	protectionReason_partner: {en: 'partner community, goes through', hu: 'partnerszerver, átmegy'},
	protectionReason_always: {en: 'always goes through', hu: 'mindig átmegy'},
	protectionReason_listed: {en: 'on the list', hu: 'szerepel a listán'},
	protectionReason_lookalike: {
		en: 'looks like a forbidden site, written with other letters',
		hu: 'egy tiltott oldal hasonmása, más betűkkel írva',
	},
	protectionReason_not_listed: {en: 'not on the list', hu: 'nem szerepel a listán'},
	protectionReason_unknown: {en: 'this invite does not exist or has ended', hu: 'nem létező vagy lejárt meghívó'},
	protectionReason_foreign: {en: 'invite to another community', hu: 'másik közösség meghívója'},
	protectionReason_off: {en: 'this rule is off, goes through', hu: 'ez a szabály ki van kapcsolva, átmegy'},
	protectionBlocked_flood: {
		en: 'You are sending messages too quickly. Wait a little.',
		hu: 'Túl gyorsan küldöd az üzeneteket. Várj egy kicsit.',
	},
	protectionBlocked_repeat: {
		en: 'You sent the same message too many times.',
		hu: 'Túl sokszor küldted el ugyanazt az üzenetet.',
	},
	protectionBlocked_mentions: {
		en: 'Your message mentions too many members or roles.',
		hu: 'Az üzeneted túl sok tagot vagy rangot említ.',
	},
	protectionBlocked_invites: {
		en: 'Invites to other communities are not allowed here.',
		hu: 'Itt nem engedélyezettek más közösségek meghívói.',
	},
	protectionBlocked_pages: {
		en: 'Your message contains a link that is not allowed here.',
		hu: 'Az üzeneted itt nem engedélyezett linket tartalmaz.',
	},
	protectionNotSent: {en: 'Your message was not sent.', hu: 'Az üzeneted nem lett elküldve.'},
	protectionNotSaved: {en: 'The change was not saved.', hu: 'A módosítás nem lett elmentve.'},
	protectionErrorDisabled: {
		en: 'The message protection is turned off on this instance.',
		hu: 'Az üzenetvédelem ki van kapcsolva ezen a példányon.',
	},
	protectionErrorDomain: {
		en: 'This is no site. Enter an address like example.com.',
		hu: 'Ez nem egy oldal címe. Ilyen formában add meg: pelda.hu.',
	},
	protectionErrorPartner: {
		en: 'This is no working invite link to another community.',
		hu: 'Ez nem egy másik közösség működő meghívólinkje.',
	},
	protectionErrorTooMany: {en: 'There are too many entries in a list.', hu: 'Túl sok elem van az egyik listában.'},
	protectionErrorBlocked: {
		en: 'One of the new entries is already forbidden on the whole instance, so it is not needed here. Remove it from the list, then save.',
		hu: 'Az egyik új elem az egész példányon tiltott, ezért itt nincs rá szükség. Vedd ki a listából, és mentsd újra.',
	},
	audit_protection_on: {en: 'Turned on the message protection', hu: 'Bekapcsolta az üzenetvédelmet'},
	audit_protection_off: {en: 'Turned off the message protection', hu: 'Kikapcsolta az üzenetvédelmet'},
	audit_protection_moderators_on: {
		en: 'Made moderators exempt from the message protection',
		hu: 'A moderátorok kivételek lettek az üzenetvédelemben',
	},
	audit_protection_moderators_off: {
		en: 'The message protection checks moderators too',
		hu: 'Az üzenetvédelem a moderátorokat is ellenőrzi',
	},
	audit_protection_rule_on: {
		en: 'Message protection rule set: {rule} ({details})',
		hu: 'Üzenetvédelmi szabály beállítva: {rule} ({details})',
	},
	audit_protection_rule_off: {
		en: 'Message protection rule turned off: {rule}',
		hu: 'Üzenetvédelmi szabály kikapcsolva: {rule}',
	},
	audit_protection_timeout: {
		en: 'Set the timeout of the message protection to {length}',
		hu: 'Az üzenetvédelem ideiglenes korlátozásának hossza ez lett: {length}',
	},
	audit_protection_log_channel: {
		en: 'Set the message protection log channel to {channel}',
		hu: 'Az üzenetvédelem naplócsatornája ez lett: {channel}',
	},
	audit_protection_log_none: {
		en: 'Removed the message protection log channel',
		hu: 'Törölte az üzenetvédelem naplócsatornáját',
	},
	audit_protection_roles: {
		en: 'Changed the exempt roles of the message protection ({count} now)',
		hu: 'Módosította az üzenetvédelem kivétel rangjait (most {count})',
	},
	audit_protection_channels: {
		en: 'Changed the exempt channels of the message protection ({count} now)',
		hu: 'Módosította az üzenetvédelem kivétel csatornáit (most {count})',
	},
	audit_protection_blocked: {
		en: 'Changed the forbidden sites: {entries}',
		hu: 'Módosította a tiltott oldalakat: {entries}',
	},
	audit_protection_allowed: {
		en: 'Changed the allowed sites: {entries}',
		hu: 'Módosította az engedélyezett oldalakat: {entries}',
	},
	audit_protection_partners: {
		en: 'Changed the partner communities: {entries}',
		hu: 'Módosította a partnerszervereket: {entries}',
	},
} as const;
