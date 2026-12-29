// SPDX-License-Identifier: AGPL-3.0-or-later

import {i18n, type MessageDescriptor} from '@lingui/core';

/*
 * Strings of the community home page. Like the other Soverix features it ships its own catalog with explicit ids
 * instead of the upstream .po files. Production has no runtime ICU compiler: only the `audit_` texts and the ones in
 * WITH_VALUES take values. Never write here how much activity the ranking needs.
 */
const T = {
	navLabel: {en: 'Home', hu: 'Kezdőlap'},
	navSelected: {en: 'Home, selected', hu: 'Kezdőlap, kiválasztva'},
	continueTo: {en: 'Continue: #{channel}', hu: 'Tovább: #{channel}'},
	continueHint: {en: 'This is where your invite leads.', hu: 'Ide szól a meghívód.'},
	loading: {en: 'Loading…', hu: 'Betöltés…'},
	unavailableTitle: {en: 'There is no home page here', hu: 'Itt nincs kezdőlap'},
	unavailableText: {
		en: 'This community does not have a home page right now. Choose a channel instead.',
		hu: 'Ennek a közösségnek most nincs kezdőlapja. Válassz inkább egy csatornát!',
	},
	welcome: {en: 'Welcome to', hu: 'Üdv itt:'},
	members: {en: '{count} members', hu: '{count} tag'},
	online: {en: '{count} online', hu: '{count} online'},
	noticeTitle: {en: 'Notice', hu: 'Közlemény'},
	rankingTitle: {en: 'Most active this week', hu: 'A hét legaktívabbjai'},
	rankingNote: {
		en: 'The last 7 days in this community. Only people who chose to appear on the leaderboard are listed.',
		hu: 'Az elmúlt 7 nap ebben a közösségben. Csak azok szerepelnek itt, akik ezt a ranglistánál engedélyezték.',
	},
	gathering: {
		en: 'Activity is still gathering, look back later!',
		hu: 'Még gyűlik az aktivitás, nézz vissza később!',
	},
	place: {en: 'Place {rank}', hu: '{rank}. hely'},
	ownPlace: {en: 'Your place: #{rank}', hu: 'A te helyed: {rank}.'},
	ownBehind: {en: 'Your place: behind the first {depth}', hu: 'A te helyed: az első {depth} mögött'},
	ownHidden: {
		en: 'You are hidden from the leaderboard. Only you see this.',
		hu: 'Rejtve vagy a ranglistán, ezt csak te látod.',
	},
	ownNone: {
		en: 'You have no activity here this week yet.',
		hu: 'Ezen a héten itt még nincs aktivitásod.',
	},
	ownOff: {
		en: 'You chose not to appear on home pages, so your activity is not counted here. You can change this in My Profile.',
		hu: 'Kikapcsoltad, hogy megjelenj a szerverek kezdőlapján, ezért itt nem számoljuk az aktivitásodat. A Profilomon állíthatod.',
	},
	newcomersTitle: {en: 'New here', hu: 'Új tagok'},
	newcomersNote: {
		en: 'They joined in the last 7 days. Say hello!',
		hu: 'Az elmúlt 7 napban csatlakoztak. Köszönj nekik!',
	},
	newcomersEmpty: {en: 'Nobody joined in the last 7 days.', hu: 'Az elmúlt 7 napban nem jött új tag.'},
	locked: {
		en: 'You will see the names here once you have the role that this community asks for.',
		hu: 'A neveket akkor látod itt, ha megkaptad a közösség által kért rangot.',
	},
	linksTitle: {en: 'Useful links', hu: 'Hasznos linkek'},

	teamTitle: {en: 'Our team', hu: 'A csapatunk'},
	teamLeave: {en: 'Leave the team', hu: 'Levétel a csapatból'},
	teamLeaveNote: {
		en: 'Your card disappears from this home page, and this community can only add you to its team again if you allow it in My Profile. Your roles do not change, and nobody is notified.',
		hu: 'A kártyád eltűnik erről a kezdőlapról, és ez a szerver csak akkor vehet fel újra a csapatába, ha a Profilomon engedélyezed. A rangjaid nem változnak, és senki nem kap róla értesítést.',
	},
	teamLeft: {en: 'You are no longer shown in the team', hu: 'Már nem szerepelsz a csapatban'},

	contactTitle: {en: 'Contact', hu: 'Kapcsolat'},
	contactEmail: {en: 'Email', hu: 'E-mail'},
	contactCopy: {en: 'Copy', hu: 'Másolás'},
	site_website: {en: 'Website', hu: 'Weboldal'},
	site_twitter: {en: 'Twitter', hu: 'Twitter'},
	site_bluesky: {en: 'Bluesky', hu: 'Bluesky'},
	site_mastodon: {en: 'Mastodon', hu: 'Mastodon'},
	site_telegram: {en: 'Telegram', hu: 'Telegram'},
	site_instagram: {en: 'Instagram', hu: 'Instagram'},
	site_facebook: {en: 'Facebook', hu: 'Facebook'},
	site_tiktok: {en: 'TikTok', hu: 'TikTok'},
	site_youtube: {en: 'YouTube', hu: 'YouTube'},
	site_twitch: {en: 'Twitch', hu: 'Twitch'},
	site_github: {en: 'GitHub', hu: 'GitHub'},
	site_discord: {en: 'Discord', hu: 'Discord'},
	site_furaffinity: {en: 'FurAffinity', hu: 'FurAffinity'},

	// My Profile
	leftTeams: {en: 'Teams you left', hu: 'Csapatok, ahonnan levetted magad'},
	leftTeamsHint: {
		en: 'These communities cannot add you to the team on their home page.',
		hu: 'Ezek a szerverek nem vehetnek fel a kezdőlapjuk csapatába.',
	},
	leftTeamsAllow: {en: 'Allow again', hu: 'Újra engedélyezem'},
	privacyTitle: {en: 'Community home pages', hu: 'Szerverek kezdőlapja'},
	privacyDescription: {
		en: 'Communities can have a page of their own that introduces some of their members.',
		hu: 'A szervereknek lehet saját kezdőlapjuk, amely néhány tagjukat is bemutatja.',
	},
	privacyShown: {en: 'I appear on the home pages of communities', hu: 'Megjelenek a szerverek kezdőlapján'},
	privacyShownHint: {
		en: 'Off: no community lists you among its most active or new members or in its team, and your weekly activity is not counted. What was counted this week is deleted. Your level and the global leaderboard do not change.',
		hu: 'Kikapcsolva egyik szerver sem mutat a legaktívabbak, az új tagok és a csapat között, és a heti aktivitásodat sem számoljuk. Az eddigi heti adatod törlődik. A szinted és a globális ranglista nem változik.',
	},

	// Settings
	tabLabel: {en: 'Home page', hu: 'Kezdőlap'},
	tabDescription: {
		en: 'A page of its own for your community, above the channels. Choose what is on it, and in which order.',
		hu: 'Saját oldal a közösségednek, a csatornák felett. Te döntöd el, mi legyen rajta, és milyen sorrendben.',
	},
	enable: {en: 'Turn on the home page', hu: 'Kezdőlap bekapcsolása'},
	enableHint: {
		en: 'Members find it at the top of the channel list. When nothing is turned on below, it does not appear.',
		hu: 'A tagok a csatornalista tetején találják. Ha lent semmi nincs bekapcsolva, nem jelenik meg.',
	},
	openOnJoin: {en: 'Home page when joining', hu: 'Kezdőlap belépéskor'},
	openOnJoinHint: {
		en: 'On: whoever has just joined sees the home page once, with a button to the channel of their invite; off: the channel of the invite opens right away.',
		hu: 'Bekapcsolva az új belépő egyszer a kezdőlapot látja, rajta egy gombbal a meghívója csatornájára; kikapcsolva rögtön a meghívó csatornája nyílik meg.',
	},
	baseRole: {en: 'Base role', hu: 'Alaprang'},
	baseRoleHint: {
		en: 'Names are only visible to members with this role, and only activity in channels that this role can see counts.',
		hu: 'A neveket csak az látja, akinek megvan ez a rangja, és csak az ezzel a ranggal látható csatornák aktivitása számít.',
	},
	everyone: {en: 'Everyone', hu: 'Mindenki'},
	unknownRole: {en: 'Deleted role', hu: 'Törölt rang'},
	warn_base_role_missing: {
		en: 'The base role was deleted. Until you choose another one, nothing is counted and nobody sees a name.',
		hu: 'Az alaprangot törölték. Amíg nem választasz másikat, semmi nem számít bele, és senki nem lát neveket.',
	},
	warn_base_role_no_channels: {
		en: 'Members with only this role cannot write in any channel, so the ranking will stay empty.',
		hu: 'Ezzel a ranggal egyetlen csatornába sem lehet írni, ezért a ranglista üres marad.',
	},
	warn_base_role_few_channels: {
		en: 'Members with only this role can write in one channel, so hardly any activity will count.',
		hu: 'Ezzel a ranggal csak egy csatornába lehet írni, ezért alig fog aktivitás beleszámítani.',
	},
	useSuggested: {en: 'Use the suggested role: {role}', hu: 'Ajánlott rang használata: {role}'},
	warn_levels_off: {
		en: 'Levels are not turned on for this instance, so the ranking does not appear.',
		hu: 'A szintrendszer nincs bekapcsolva ezen a példányon, ezért a ranglista nem jelenik meg.',
	},
	warn_link_missing: {
		en: 'A link leads to a channel that no longer exists. Members do not see it.',
		hu: 'Az egyik link olyan csatornára mutat, ami már nem létezik. A tagok nem látják.',
	},
	warn_link_hidden: {
		en: 'Members with only the base role cannot see this channel, so they do not get the link either:',
		hu: 'Csak az alaprangú tagok ezt a csatornát nem látják, ezért a linket sem:',
	},
	warn_content_blocked: {
		en: 'This text is no longer allowed on the instance. Members do not see it until you change it.',
		hu: 'Ez a szöveg már nem engedélyezett ezen a példányon. A tagok nem látják, amíg nem módosítod.',
	},
	blocksTitle: {en: 'Contents of the page', hu: 'Az oldal tartalma'},
	block_hero: {en: 'Cover', hu: 'Borító'},
	block_hero_hint: {
		en: 'The cover image, icon and name of the community, with the number of members.',
		hu: 'A borítókép, a közösség ikonja és neve, a taglétszámmal.',
	},
	coverHint: {
		en: 'An image only for this page. Without one, the banner of the community is shown.',
		hu: 'Csak ezen az oldalon látszó kép. Ha nincs, a közösség bannere látszik.',
	},
	coverSize: {
		en: 'Recommended: {size} pixels (4:1), at least {minWidth} pixels wide. PNG, JPG, WebP or AVIF, up to {maxSize}.',
		hu: 'Ajánlott: {size} képpont (4:1), legalább {minWidth} képpont széles. PNG, JPG, WebP vagy AVIF, legfeljebb {maxSize}.',
	},
	coverImmediate: {
		en: 'An upload or removal takes effect at once, you do not need to save.',
		hu: 'A feltöltés és az eltávolítás azonnal érvényes, menteni nem kell.',
	},
	coverUpload: {en: 'Upload cover image', hu: 'Borítókép feltöltése'},
	coverReplace: {en: 'Replace cover image', hu: 'Borítókép cseréje'},
	coverRemove: {en: 'Remove cover image', hu: 'Borítókép eltávolítása'},
	coverUploaded: {en: 'Cover image uploaded', hu: 'Borítókép feltöltve'},
	coverRemoved: {en: 'Cover image removed', hu: 'Borítókép eltávolítva'},
	cropTitle: {en: 'Crop cover image', hu: 'Borítókép vágása'},
	cropText: {
		en: 'Computers show the whole frame. Phones show the part between the dashed lines.',
		hu: 'Számítógépen a teljes keret látszik, mobilon a szaggatott vonalak közötti rész.',
	},
	cropPhone: {en: 'On phones', hu: 'Mobilon'},
	cropSave: {en: 'Upload', hu: 'Feltöltés'},
	block_notice: {en: 'Notice', hu: 'Közlemény'},
	block_notice_hint: {en: 'A text of your own, with formatting.', hu: 'Saját szöveg, formázással.'},
	block_ranking: {en: 'Most active this week', hu: 'A hét legaktívabbjai'},
	block_ranking_hint: {
		en: 'A podium and bars. The points are never shown, and who hides on the leaderboard is not listed.',
		hu: 'Dobogó és sávok. A pontszám soha nem látszik, és aki rejtve van a ranglistán, az itt sem szerepel.',
	},
	block_newcomers: {en: 'New members', hu: 'Új tagok'},
	block_newcomers_hint: {
		en: 'Who joined in the last 7 days. It is hidden during a raid.',
		hu: 'Akik az elmúlt 7 napban csatlakoztak. Raid alatt nem látszik.',
	},
	block_links: {en: 'Links', hu: 'Linkek'},
	block_links_hint: {en: 'Buttons to websites or channels.', hu: 'Gombok weboldalakra vagy csatornákra.'},
	block_team: {en: 'Team', hu: 'Csapat'},
	block_team_hint: {
		en: 'Introduces the people who run the community. While nobody is in it, it does not appear.',
		hu: 'A szerver vezetőségének bemutatása. Amíg senki nincs benne, nem jelenik meg.',
	},
	teamAdd: {en: 'Add a member', hu: 'Tag felvétele'},
	teamSearch: {en: 'Search members', hu: 'Tagok keresése'},
	teamAddHint: {
		en: 'Up to {max} people. Everybody you add gets a message from Soverix and can leave the team at any time.',
		hu: 'Legfeljebb {max} tag. Akit felveszel, üzenetet kap a Soverixtől, és bármikor leveheti magát.',
	},
	teamMemberTitle: {en: 'Title', hu: 'Titulus'},
	teamMemberTitleExample: {en: 'For example: Founder', hu: 'Például: Alapító'},
	teamTitleMissing: {en: 'Write a title.', hu: 'Írj titulust.'},
	teamUnavailable: {en: 'Cannot be shown', hu: 'Nem jeleníthető meg'},
	teamRemove: {en: 'Remove', hu: 'Eltávolítás'},
	sampleFounder: {en: 'Founder', hu: 'Alapító'},
	sampleAdmin: {en: 'Administrator', hu: 'Adminisztrátor'},
	sampleModerator: {en: 'Moderator', hu: 'Moderátor'},
	sampleEvents: {en: 'Event organizer', hu: 'Eseményszervező'},
	block_contact: {en: 'Contact', hu: 'Kapcsolat'},
	block_contact_hint: {
		en: 'An email address and your profiles on other sites. While it is empty, it does not appear.',
		hu: 'E-mail-cím és a közösségi oldalaitok. Amíg üres, nem jelenik meg.',
	},
	contactEmailField: {en: 'Email address', hu: 'E-mail-cím'},
	contactEmailHint: {
		en: 'Every member sees it, do not enter a private address.',
		hu: 'Minden tag látja, ne privát címet adj meg.',
	},
	contactEmailProblem: {en: 'This is not an email address.', hu: 'Ez nem e-mail-cím.'},
	profileSite: {en: 'Site', hu: 'Oldal'},
	profileAdd: {en: 'Add a profile', hu: 'Közösségi oldal hozzáadása'},
	profileRemove: {en: 'Remove', hu: 'Törlés'},
	profileProblem_site: {
		en: 'This address does not belong to the chosen site.',
		hu: 'Ez a cím nem a kiválasztott oldalhoz tartozik.',
	},
	moveUp: {en: 'Move up', hu: 'Feljebb'},
	moveDown: {en: 'Move down', hu: 'Lejjebb'},
	noticeText: {en: 'Text', hu: 'Szöveg'},
	noticeHint: {en: 'Only links that start with https:// are allowed.', hu: 'Csak https:// kezdetű link lehet benne.'},
	linkLabel: {en: 'Label', hu: 'Felirat'},
	linkKind: {en: 'Leads to', hu: 'Hová vezet'},
	linkKind_url: {en: 'Website', hu: 'Weboldal'},
	linkKind_channel: {en: 'Channel', hu: 'Csatorna'},
	linkUrl: {en: 'Address', hu: 'Cím'},
	linkChannel: {en: 'Channel', hu: 'Csatorna'},
	chooseChannel: {en: 'Choose a channel', hu: 'Válassz csatornát'},
	unknownChannel: {en: 'Unknown channel', hu: 'Ismeretlen csatorna'},
	linkAdd: {en: 'Add a link', hu: 'Link hozzáadása'},
	linkRemove: {en: 'Remove link', hu: 'Link törlése'},
	linkProblem_label: {en: 'Write a label.', hu: 'Írj feliratot.'},
	linkProblem_url: {en: 'Write an address that starts with https://', hu: 'Írj https:// kezdetű címet.'},
	linkProblem_channel: {en: 'Choose a channel.', hu: 'Válassz csatornát.'},
	preview: {en: 'Preview', hu: 'Előnézet'},
	sample: {en: 'Sample', hu: 'Minta'},
	previewNote: {
		en: 'It shows your changes before you save them. Whatever is marked “Sample” is made up.',
		hu: 'A módosításaidat már mentés előtt mutatja. Ami mellett „Minta” áll, az kitalált adat.',
	},
	previewEmpty: {
		en: 'Nothing is turned on, so the home page does not appear in the channel list.',
		hu: 'Semmi nincs bekapcsolva, ezért a kezdőlap nem jelenik meg a csatornalistában.',
	},
	save: {en: 'Save', hu: 'Mentés'},
	reset: {en: 'Reset', hu: 'Visszaállítás'},
	saved: {en: 'Saved', hu: 'Mentve'},
	errorGeneric: {en: 'Something went wrong. Try again.', hu: 'Valami hiba történt. Próbáld újra.'},
	errorBlocked: {
		en: 'The text or a link is not allowed on this instance.',
		hu: 'A szöveg vagy az egyik link nem engedélyezett ezen a példányon.',
	},
	errorDisabled: {
		en: 'Home pages are turned off on this instance.',
		hu: 'A kezdőlap ki van kapcsolva ezen a példányon.',
	},
	errorRole: {en: 'This role cannot be the base role.', hu: 'Ez a rang nem lehet alaprang.'},
	errorNotHttps: {
		en: 'Only links that start with https:// are allowed.',
		hu: 'Csak https:// kezdetű link lehet az oldalon.',
	},
	errorOtherSite: {
		en: 'An address does not belong to the chosen site.',
		hu: 'Az egyik cím nem a kiválasztott oldalhoz tartozik.',
	},
	errorChannel: {
		en: 'A link leads to a channel that is not here, or that you cannot see.',
		hu: 'Az egyik link olyan csatornára mutat, ami nincs itt, vagy amit nem látsz.',
	},
	errorTeamMember: {
		en: 'This member cannot be added to the team.',
		hu: 'Ez a tag nem vehető fel a csapatba.',
	},
	errorTitleReserved: {
		en: 'This title contains a name that is reserved on this instance.',
		hu: 'Ebben a titulusban olyan név van, amely ezen a példányon foglalt.',
	},
	errorCover: {
		en: 'This image cannot be used. It must be a PNG, JPG, WebP or AVIF up to 8 MB, and at least 960 × 240 pixels.',
		hu: 'Ez a kép nem használható. PNG, JPG, WebP vagy AVIF lehet, legfeljebb 8 MB, és legalább 960 × 240 képpont.',
	},
	errorIncomplete: {
		en: 'Something is missing or wrong in the marked fields.',
		hu: 'A megjelölt mezőkben hiányzik vagy hibás valami.',
	},

	audit_on: {en: 'Turned on the home page', hu: 'Bekapcsolta a kezdőlapot'},
	audit_off: {en: 'Turned off the home page', hu: 'Kikapcsolta a kezdőlapot'},
	audit_join_on: {en: 'New members start on the home page', hu: 'Az új belépőknek a kezdőlap nyílik meg'},
	audit_join_off: {
		en: 'New members start in the channel of their invite',
		hu: 'Az új belépőknek a meghívó csatornája nyílik meg',
	},
	audit_role: {en: 'Set the base role of the home page to {role}', hu: 'A kezdőlap alaprangja ez lett: {role}'},
	audit_role_everyone: {
		en: 'Set the base role of the home page to everyone',
		hu: 'A kezdőlap alaprangja „Mindenki” lett',
	},
	audit_blocks: {en: 'The home page shows: {blocks}', hu: 'A kezdőlapon ez látszik: {blocks}'},
	audit_blocks_none: {en: 'The home page shows nothing', hu: 'A kezdőlapon semmi nem látszik'},
	audit_notice: {en: 'Changed the notice of the home page', hu: 'Módosította a kezdőlap közleményét'},
	audit_links: {en: 'Changed the links of the home page', hu: 'Módosította a kezdőlap linkjeit'},
	audit_team: {en: 'Changed the team of the home page', hu: 'Módosította a kezdőlap csapatát'},
	audit_contact: {en: 'Changed the contacts of the home page', hu: 'Módosította a kezdőlap kapcsolati adatait'},
	audit_cover: {en: 'Uploaded a cover image for the home page', hu: 'Borítóképet töltött fel a kezdőlaphoz'},
	audit_cover_removed: {en: 'Removed the cover image of the home page', hu: 'Eltávolította a kezdőlap borítóképét'},
} as const;

export type ServerHomeTextKey = keyof typeof T;

const WITH_VALUES: ReadonlySet<string> = new Set([
	'continueTo',
	'members',
	'online',
	'place',
	'ownPlace',
	'ownBehind',
	'useSuggested',
	'coverSize',
	'teamAddHint',
] satisfies Array<ServerHomeTextKey>);

const idOf = (key: string) => `soverix.server_home.${key}`;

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
const SENTINEL_ID = idOf('navLabel');

export function serverHomeText(key: ServerHomeTextKey, values?: Record<string, string | number>): string {
	return i18n._(idOf(key), values);
}

/** For upstream code that takes a descriptor. */
export function serverHomeDescriptor(key: ServerHomeTextKey): MessageDescriptor {
	return {id: idOf(key)};
}

function install(): void {
	const locale = i18n.locale;
	if (!locale || Object.hasOwn(i18n.messages, SENTINEL_ID)) return;
	i18n.load(locale, locale === 'hu' || locale.startsWith('hu-') ? HU_MESSAGES : EN_MESSAGES);
}

i18n.on('change', install);
install();
