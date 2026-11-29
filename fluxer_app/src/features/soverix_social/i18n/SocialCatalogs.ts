// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Messages} from '@lingui/core';

/**
 * Compiled catalogs for the Soverix Social strings declared in SocialMessages.ts.
 * Kept free of Lingui macros so they can be checked without the build.
 *
 * Production builds have no runtime ICU compiler, so these are written in Lingui's compiled
 * form: plain text is `["text"]`, a variable is `["text ", ["name"]]`, a plural is
 * `[["count", "plural", {one: [...], other: [...]}]]`.
 */

/** Lingui's compiled message form (not exported by @lingui/core, so derived from `Messages`). */
export type CompiledMessage = Exclude<Messages[string], string>;

export type SocialKey =
	| 'navLabel'
	| 'pageTitle'
	| 'refresh'
	| 'composerPlaceholder'
	| 'composerPost'
	| 'composerAddImage'
	| 'composerRemoveImage'
	| 'composerAudience'
	| 'composerCommentPolicy'
	| 'policyEveryone'
	| 'policyFriends'
	| 'policyNobody'
	| 'feedEmptyTitle'
	| 'feedEmptyDescription'
	| 'feedLoadMore'
	| 'feedEnd'
	| 'feedError'
	| 'notEnabledTitle'
	| 'notEnabledDescription'
	| 'retry'
	| 'like'
	| 'unlike'
	| 'likeCount'
	| 'commentCount'
	| 'likedBy'
	| 'deletePost'
	| 'deletePostTitle'
	| 'deletePostBody'
	| 'delete'
	| 'commentsDisabled'
	| 'commentPlaceholder'
	| 'replyPlaceholder'
	| 'send'
	| 'reply'
	| 'deleteComment'
	| 'commentDeleted'
	| 'commentUnavailable'
	| 'showMoreReplies'
	| 'loadMoreComments'
	| 'errorGeneric'
	| 'errorTooLong'
	| 'errorRateLimited'
	| 'errorUnavailable'
	| 'errorImageTooLarge'
	| 'errorImageType'
	| 'errorImageTooManyPixels'
	| 'errorPayloadTooLarge'
	| 'errorTooManyImages'
	| 'editPost'
	| 'edited'
	| 'editedAt'
	| 'save'
	| 'cancel'
	| 'historyTitle'
	| 'historyVersion'
	| 'historyCurrent'
	| 'historyOriginal'
	| 'historyEmptyBody'
	| 'close'
	| 'errorEditLimit'
	| 'unknownUser'
	| 'moreOptions'
	| 'menuEdit'
	| 'menuCommentSettings'
	| 'menuCopyLink'
	| 'menuBlockUser'
	| 'menuClosePoll'
	| 'deleteCommentTitle'
	| 'deleteCommentBody'
	| 'closePollTitle'
	| 'closePollBody'
	| 'backToFeed'
	| 'singlePostTitle'
	| 'wallEmpty'
	| 'wallFriendsOnly'
	| 'viewProfile'
	| 'showPosts'
	| 'composerAddPoll'
	| 'composerRemovePoll'
	| 'pollOptionPlaceholder'
	| 'pollAddOption'
	| 'pollRemoveOption'
	| 'pollMultiple'
	| 'pollShowVoters'
	| 'pollDuration'
	| 'pollDurationNone'
	| 'pollDuration1h'
	| 'pollDuration1d'
	| 'pollDuration3d'
	| 'pollDuration7d'
	| 'pollDurationCustom'
	| 'pollDeadlineInvalid'
	| 'pollNeedsOptions'
	| 'pollVote'
	| 'pollVoterCount'
	| 'pollEndsIn'
	| 'pollFinal'
	| 'pollClosedAt'
	| 'pollResultsHidden'
	| 'pollVotersPublic'
	| 'pollChangeVote'
	| 'pollWithdraw'
	| 'pollYourChoice'
	| 'pollMultipleHint'
	| 'pollVotersOf'
	| 'pollShowVotersOf'
	| 'pollLocked'
	| 'pollTitle'
	| 'errorPollClosed'
	| 'errorPollOptions'
	| 'feedTabEveryone'
	| 'feedTabFriends'
	| 'feedTabs'
	| 'feedEveryoneEmptyDescription'
	| 'composerVisibility'
	| 'visibilityFriends'
	| 'visibilityPublic'
	| 'postPublic'
	| 'addEmoji'
	| 'postingBannedTitle'
	| 'postingBannedUntil'
	| 'postingBannedForever'
	| 'errorPostingBanned'
	| 'errorPublicNotAllowed'
	| 'errorCannotReportOwn'
	| 'errorReportHandled'
	| 'menuReport'
	| 'menuModDelete'
	| 'menuModerateUser'
	| 'modDeletePostBody'
	| 'modDeleteCommentBody'
	| 'reportTitlePost'
	| 'reportTitleComment'
	| 'reportReasonNsfw'
	| 'reportReasonSpam'
	| 'reportReasonHarassment'
	| 'reportReasonOther'
	| 'reportNote'
	| 'reportNoteRequired'
	| 'reportSend'
	| 'reportThanks'
	| 'modUserTitle'
	| 'modCanPostPublic'
	| 'modBanSection'
	| 'modBanDuration'
	| 'modBan30d'
	| 'modBanPermanent'
	| 'modBanReason'
	| 'modBanApply'
	| 'modUnban'
	| 'modBannedUntil'
	| 'modBannedForever'
	| 'modNotBanned'
	| 'modSaved'
	| 'adminTitle'
	| 'adminTabReports'
	| 'adminTabUsers'
	| 'adminTabSettings'
	| 'adminTabLog'
	| 'adminStatusOpen'
	| 'adminStatusResolved'
	| 'adminStatusDismissed'
	| 'adminNoReports'
	| 'adminReportedBy'
	| 'adminAuthor'
	| 'adminOpenReports'
	| 'adminContentDeleted'
	| 'adminDeleteContent'
	| 'adminDismiss'
	| 'adminResolve'
	| 'adminOpenPost'
	| 'adminUsersEmpty'
	| 'adminUserIdPlaceholder'
	| 'adminUserOpen'
	| 'adminSettingHint'
	| 'adminSettingReset'
	| 'adminLogEmpty'
	| 'settingPostMaxLength'
	| 'settingCommentMaxLength'
	| 'settingMaxMedia'
	| 'settingMaxRevisions'
	| 'settingPollOptionMaxLength'
	| 'settingRatePosts'
	| 'settingRateComments'
	| 'settingRateLikes'
	| 'settingRateEdits'
	| 'settingRateVotes'
	| 'settingRateReports'
	| 'actionDeletePost'
	| 'actionDeleteComment'
	| 'actionGrantPublic'
	| 'actionRevokePublic'
	| 'actionBan'
	| 'actionUnban'
	| 'actionUpdateSettings'
	| 'actionResolveReport'
	| 'actionDismissReport'
	| 'adminTargetComment';

export type SocialCatalog = Record<SocialKey, CompiledMessage>;

const plural = (variable: string, one: CompiledMessage, other: CompiledMessage): CompiledMessage => [
	[variable, 'plural', {one, other}],
];

export const EN_CATALOG: SocialCatalog = {
	navLabel: ['Social'],
	pageTitle: ['Social'],
	refresh: ['Refresh'],
	composerPlaceholder: ["What's new with you?"],
	composerPost: ['Post'],
	composerAddImage: ['Add image'],
	composerRemoveImage: ['Remove image'],
	composerAudience: ['Visible to your friends'],
	composerCommentPolicy: ['Who can comment'],
	policyEveryone: ['Everyone who can see it'],
	policyFriends: ['Only my friends'],
	policyNobody: ['Nobody else'],
	feedEmptyTitle: ['Nothing here yet'],
	feedEmptyDescription: ['Posts from you and your friends show up here.'],
	feedLoadMore: ['Load more'],
	feedEnd: ["You're all caught up."],
	feedError: ['Social could not be loaded.'],
	notEnabledTitle: ['Social is in closed beta'],
	notEnabledDescription: ["Social isn't available for your account yet."],
	retry: ['Try again'],
	like: ['Like'],
	unlike: ['Remove like'],
	likeCount: plural('count', ['#', ' like'], ['#', ' likes']),
	commentCount: plural('count', ['#', ' comment'], ['#', ' comments']),
	likedBy: ['Liked by'],
	deletePost: ['Delete post'],
	deletePostTitle: ['Delete this post?'],
	deletePostBody: ['The post, its images, likes and comments will disappear for everyone. This cannot be undone.'],
	delete: ['Delete'],
	commentsDisabled: ['Comments are turned off.'],
	commentPlaceholder: ['Write a comment…'],
	replyPlaceholder: ['Write a reply…'],
	send: ['Send'],
	reply: ['Reply'],
	deleteComment: ['Delete comment'],
	commentDeleted: ['Deleted comment'],
	commentUnavailable: ['This comment is not available'],
	showMoreReplies: plural('count', ['Show ', '#', ' more reply'], ['Show ', '#', ' more replies']),
	loadMoreComments: ['Load more comments'],
	errorGeneric: ['Something went wrong.'],
	errorTooLong: ['Too long: at most ', ['max'], ' characters.'],
	errorRateLimited: ['Slow down a little and try again shortly.'],
	errorUnavailable: ['This post is not available.'],
	errorImageTooLarge: ['The image is too large (max ', ['size'], ' MB).'],
	errorImageType: ['This file type is not supported.'],
	errorImageTooManyPixels: ['The image resolution is too high (max ', ['mp'], ' megapixels).'],
	errorPayloadTooLarge: ['This is too large to send.'],
	errorTooManyImages: ['At most ', ['max'], ' images per post.'],
	editPost: ['Edit post'],
	edited: ['edited'],
	editedAt: ['Edited ', ['date'], '. Show the edit history'],
	save: ['Save'],
	cancel: ['Cancel'],
	historyTitle: ['Edit history'],
	historyVersion: ['Version ', ['version']],
	historyCurrent: ['Current'],
	historyOriginal: ['Original'],
	historyEmptyBody: ['No text'],
	close: ['Close'],
	errorEditLimit: ['This post cannot be edited again (it keeps at most ', ['max'], ' earlier versions).'],
	unknownUser: ['Unknown user'],
	moreOptions: ['More options'],
	menuEdit: ['Edit'],
	menuCommentSettings: ['Comment settings'],
	menuCopyLink: ['Copy link'],
	menuBlockUser: ['Block user'],
	menuClosePoll: ['Close poll'],
	deleteCommentTitle: ['Delete this comment?'],
	deleteCommentBody: ['The comment disappears for everyone; replies to it stay. This cannot be undone.'],
	closePollTitle: ['Close the poll now?'],
	closePollBody: ['Nobody can vote after this, and everyone sees the final results. This cannot be undone.'],
	backToFeed: ['Back to the feed'],
	singlePostTitle: ['Post'],
	wallEmpty: ['No posts to show.'],
	wallFriendsOnly: ['You only see the posts of your friends.'],
	viewProfile: ['View profile'],
	showPosts: ['Show posts'],
	composerAddPoll: ['Add poll'],
	composerRemovePoll: ['Remove poll'],
	pollOptionPlaceholder: ['Option ', ['number']],
	pollAddOption: ['Add option'],
	pollRemoveOption: ['Remove option'],
	pollMultiple: ['Allow multiple answers'],
	pollShowVoters: ['Show who voted for what'],
	pollDuration: ['Deadline'],
	pollDurationNone: ['None'],
	pollDuration1h: ['1 hour'],
	pollDuration1d: ['1 day'],
	pollDuration3d: ['3 days'],
	pollDuration7d: ['7 days'],
	pollDurationCustom: ['Custom'],
	pollDeadlineInvalid: ['Pick a time at least ', ['minutes'], ' minutes and at most ', ['days'], ' days from now.'],
	pollNeedsOptions: ['Fill in at least ', ['min'], ' different options.'],
	pollVote: ['Vote'],
	pollVoterCount: plural('count', ['#', ' voter'], ['#', ' voters']),
	pollEndsIn: ['Ends ', ['time']],
	pollFinal: ['Final results'],
	pollClosedAt: ['Closed ', ['date']],
	pollResultsHidden: ['The results show after you vote.'],
	pollVotersPublic: ['Your vote is visible to others.'],
	pollChangeVote: ['Change vote'],
	pollWithdraw: ['Remove vote'],
	pollYourChoice: ['Your choice'],
	pollMultipleHint: ['You can choose more than one.'],
	pollVotersOf: ['Voted for “', ['option'], '”'],
	pollShowVotersOf: ['Show who voted for this'],
	pollLocked: ['The poll already has votes, so its options cannot change.'],
	pollTitle: ['Poll'],
	errorPollClosed: ['The poll is already closed.'],
	errorPollOptions: ['Every poll option must be filled in, and no two may be the same.'],
	feedTabEveryone: ['Everyone'],
	feedTabFriends: ['Friends'],
	feedTabs: ['Feed'],
	feedEveryoneEmptyDescription: ["Public posts on Soverix and your friends' posts show up here."],
	composerVisibility: ['Visible to'],
	visibilityFriends: ['Your friends'],
	visibilityPublic: ['Everyone'],
	postPublic: ['Visible to everyone'],
	addEmoji: ['Add emoji'],
	postingBannedTitle: ['You cannot post on Social'],
	postingBannedUntil: ['Until ', ['date'], '. Reason: ', ['reason']],
	postingBannedForever: ['Permanently. Reason: ', ['reason']],
	errorPostingBanned: ['You cannot post on Social right now.'],
	errorPublicNotAllowed: ['Only staff and invited users can post to Everyone.'],
	errorCannotReportOwn: ['You cannot report your own content.'],
	errorReportHandled: ['This report has already been handled.'],
	menuReport: ['Report'],
	menuModDelete: ['Delete (moderator)'],
	menuModerateUser: ['Moderate user…'],
	modDeletePostBody: ['The post disappears for everyone. The action is logged.'],
	modDeleteCommentBody: ['The comment disappears for everyone. The action is logged.'],
	reportTitlePost: ['Report post'],
	reportTitleComment: ['Report comment'],
	reportReasonNsfw: ['NSFW content'],
	reportReasonSpam: ['Spam'],
	reportReasonHarassment: ['Harassment'],
	reportReasonOther: ['Other'],
	reportNote: ['Details (optional)'],
	reportNoteRequired: ['Describe the problem'],
	reportSend: ['Send report'],
	reportThanks: ['Thanks, the moderators got your report.'],
	modUserTitle: ['Moderate ', ['name']],
	modCanPostPublic: ['Can post to Everyone'],
	modBanSection: ['Posting ban'],
	modBanDuration: ['Duration'],
	modBan30d: ['30 days'],
	modBanPermanent: ['Permanent'],
	modBanReason: ['Reason (the user sees it)'],
	modBanApply: ['Ban from posting'],
	modUnban: ['Lift the ban'],
	modBannedUntil: ['Banned until ', ['date'], '. Reason: ', ['reason']],
	modBannedForever: ['Banned permanently. Reason: ', ['reason']],
	modNotBanned: ['Not banned.'],
	modSaved: ['Saved.'],
	adminTitle: ['Moderation'],
	adminTabReports: ['Reports'],
	adminTabUsers: ['Users'],
	adminTabSettings: ['Settings'],
	adminTabLog: ['Log'],
	adminStatusOpen: ['Open'],
	adminStatusResolved: ['Resolved'],
	adminStatusDismissed: ['Dismissed'],
	adminNoReports: ['No reports here.'],
	adminReportedBy: ['Reported by'],
	adminAuthor: ['Author'],
	adminOpenReports: plural('count', ['#', ' open report'], ['#', ' open reports']),
	adminContentDeleted: ['The content has been deleted.'],
	adminDeleteContent: ['Delete content'],
	adminDismiss: ['Dismiss'],
	adminResolve: ['Mark resolved'],
	adminOpenPost: ['Open post'],
	adminUsersEmpty: ['Nobody has a grant or a ban.'],
	adminUserIdPlaceholder: ['User ID'],
	adminUserOpen: ['Open'],
	adminSettingHint: ['Default: ', ['value'], ' · allowed: ', ['min'], '–', ['max']],
	adminSettingReset: ['Reset'],
	adminLogEmpty: ['Nothing logged yet.'],
	settingPostMaxLength: ['Post length (characters)'],
	settingCommentMaxLength: ['Comment length (characters)'],
	settingMaxMedia: ['Images per post'],
	settingMaxRevisions: ['Versions kept per post'],
	settingPollOptionMaxLength: ['Poll option length'],
	settingRatePosts: ['Posts per hour'],
	settingRateComments: ['Comments per 10 minutes'],
	settingRateLikes: ['Likes per minute'],
	settingRateEdits: ['Edits per hour'],
	settingRateVotes: ['Votes per hour'],
	settingRateReports: ['Reports per hour'],
	actionDeletePost: ['Deleted a post'],
	actionDeleteComment: ['Deleted a comment'],
	actionGrantPublic: ['Allowed posting to Everyone'],
	actionRevokePublic: ['Revoked posting to Everyone'],
	actionBan: ['Banned from posting'],
	actionUnban: ['Lifted a posting ban'],
	actionUpdateSettings: ['Changed settings'],
	actionResolveReport: ['Resolved a report'],
	actionDismissReport: ['Dismissed a report'],
	adminTargetComment: ['Comment'],
};

export const HU_CATALOG: SocialCatalog = {
	navLabel: ['Social'],
	pageTitle: ['Social'],
	refresh: ['Frissítés'],
	composerPlaceholder: ['Mi újság veled?'],
	composerPost: ['Közzététel'],
	composerAddImage: ['Kép hozzáadása'],
	composerRemoveImage: ['Kép eltávolítása'],
	composerAudience: ['A barátaid látják'],
	composerCommentPolicy: ['Ki kommentelhet'],
	policyEveryone: ['Mindenki, aki látja'],
	policyFriends: ['Csak a barátaim'],
	policyNobody: ['Senki más'],
	feedEmptyTitle: ['Még nincs itt semmi'],
	feedEmptyDescription: ['A saját és a barátaid posztjai itt jelennek meg.'],
	feedLoadMore: ['Továbbiak betöltése'],
	feedEnd: ['Mindent láttál.'],
	feedError: ['A Social nem tölthető be.'],
	notEnabledTitle: ['A Social zárt bétában van'],
	notEnabledDescription: ['A Social a fiókodban még nem érhető el.'],
	retry: ['Újra'],
	like: ['Tetszik'],
	unlike: ['Tetszés visszavonása'],
	likeCount: [['count'], ' kedvelés'],
	commentCount: [['count'], ' komment'],
	likedBy: ['Kedvelők'],
	deletePost: ['Poszt törlése'],
	deletePostTitle: ['Törlöd a posztot?'],
	deletePostBody: [
		'A poszt a képeivel, like-jaival és kommentjeivel együtt mindenki elől eltűnik. Ez nem vonható vissza.',
	],
	delete: ['Törlés'],
	commentsDisabled: ['A kommentelés ki van kapcsolva.'],
	commentPlaceholder: ['Írj kommentet…'],
	replyPlaceholder: ['Írj választ…'],
	send: ['Küldés'],
	reply: ['Válasz'],
	deleteComment: ['Komment törlése'],
	commentDeleted: ['Törölt komment'],
	commentUnavailable: ['A komment nem érhető el'],
	showMoreReplies: ['További ', ['count'], ' válasz'],
	loadMoreComments: ['További kommentek'],
	errorGeneric: ['Valami hiba történt.'],
	errorTooLong: ['Túl hosszú: legfeljebb ', ['max'], ' karakter.'],
	errorRateLimited: ['Egy kicsit lassíts, és próbáld újra hamarosan.'],
	errorUnavailable: ['A bejegyzés nem érhető el.'],
	errorImageTooLarge: ['A kép túl nagy (legfeljebb ', ['size'], ' MB).'],
	errorImageType: ['Ez a fájltípus nem támogatott.'],
	errorImageTooManyPixels: ['A kép felbontása túl nagy (legfeljebb ', ['mp'], ' megapixel).'],
	errorPayloadTooLarge: ['Ez túl nagy a küldéshez.'],
	errorTooManyImages: ['Legfeljebb ', ['max'], ' kép lehet egy posztban.'],
	editPost: ['Poszt szerkesztése'],
	edited: ['szerkesztve'],
	editedAt: ['Szerkesztve: ', ['date'], '. Előzmények megnyitása'],
	save: ['Mentés'],
	cancel: ['Mégse'],
	historyTitle: ['Szerkesztési előzmények'],
	historyVersion: [['version'], '. verzió'],
	historyCurrent: ['Jelenlegi'],
	historyOriginal: ['Eredeti'],
	historyEmptyBody: ['Nincs szöveg'],
	close: ['Bezárás'],
	errorEditLimit: [
		'Ezt a posztot már nem lehet tovább szerkeszteni (legfeljebb ',
		['max'],
		' korábbi verziót őriz meg).',
	],
	unknownUser: ['Ismeretlen felhasználó'],
	moreOptions: ['További lehetőségek'],
	menuEdit: ['Szerkesztés'],
	menuCommentSettings: ['Kommentelés beállítása'],
	menuCopyLink: ['Link másolása'],
	menuBlockUser: ['Felhasználó letiltása'],
	menuClosePoll: ['Szavazás lezárása'],
	deleteCommentTitle: ['Törlöd a kommentet?'],
	deleteCommentBody: ['A komment mindenki elől eltűnik, a rá adott válaszok megmaradnak. Ez nem vonható vissza.'],
	closePollTitle: ['Lezárod most a szavazást?'],
	closePollBody: ['Ezután senki nem szavazhat, és mindenki látja a végeredményt. Ez nem vonható vissza.'],
	backToFeed: ['Vissza a feedhez'],
	singlePostTitle: ['Bejegyzés'],
	wallEmpty: ['Nincs megjeleníthető bejegyzés.'],
	wallFriendsOnly: ['Csak a barátaid bejegyzéseit látod.'],
	viewProfile: ['Profil megtekintése'],
	showPosts: ['Bejegyzések megtekintése'],
	composerAddPoll: ['Szavazás hozzáadása'],
	composerRemovePoll: ['Szavazás eltávolítása'],
	pollOptionPlaceholder: [['number'], '. opció'],
	pollAddOption: ['Opció hozzáadása'],
	pollRemoveOption: ['Opció törlése'],
	pollMultiple: ['Több válasz is megjelölhető'],
	pollShowVoters: ['Látszik, ki mire szavazott'],
	pollDuration: ['Határidő'],
	pollDurationNone: ['Nincs'],
	pollDuration1h: ['1 óra'],
	pollDuration1d: ['1 nap'],
	pollDuration3d: ['3 nap'],
	pollDuration7d: ['7 nap'],
	pollDurationCustom: ['Egyéni'],
	pollDeadlineInvalid: [
		'Olyan időpontot válassz, ami legalább ',
		['minutes'],
		' perc és legfeljebb ',
		['days'],
		' nap múlva van.',
	],
	pollNeedsOptions: ['Adj meg legalább ', ['min'], ' különböző opciót.'],
	pollVote: ['Szavazok'],
	pollVoterCount: [['count'], ' szavazó'],
	pollEndsIn: ['Lezárul ', ['time']],
	pollFinal: ['Végeredmény'],
	pollClosedAt: ['Lezárva: ', ['date']],
	pollResultsHidden: ['Az eredmény szavazás után látható.'],
	pollVotersPublic: ['A szavazatod mások számára látható.'],
	pollChangeVote: ['Szavazat módosítása'],
	pollWithdraw: ['Szavazat visszavonása'],
	pollYourChoice: ['A te választásod'],
	pollMultipleHint: ['Többet is választhatsz.'],
	pollVotersOf: ['Erre szavaztak: „', ['option'], '”'],
	pollShowVotersOf: ['Kik szavaztak erre'],
	pollLocked: ['A szavazás már kapott szavazatot, ezért az opciói nem módosíthatók.'],
	pollTitle: ['Szavazás'],
	errorPollClosed: ['A szavazás már lezárult.'],
	errorPollOptions: ['Minden opciót ki kell tölteni, és nem lehet két egyforma.'],
	feedTabEveryone: ['Mindenki'],
	feedTabFriends: ['Barátok'],
	feedTabs: ['Feed'],
	feedEveryoneEmptyDescription: ['A Soverix nyilvános bejegyzései és a barátaid posztjai itt jelennek meg.'],
	composerVisibility: ['Látják'],
	visibilityFriends: ['A barátaid'],
	visibilityPublic: ['Mindenki'],
	postPublic: ['Mindenki láthatja'],
	addEmoji: ['Emoji hozzáadása'],
	postingBannedTitle: ['Nem posztolhatsz a Socialon'],
	postingBannedUntil: ['Eddig: ', ['date'], '. Indok: ', ['reason']],
	postingBannedForever: ['Véglegesen. Indok: ', ['reason']],
	errorPostingBanned: ['Most nem posztolhatsz a Socialon.'],
	errorPublicNotAllowed: ['A Mindenki feedbe csak a staff és a meghívott felhasználók posztolhatnak.'],
	errorCannotReportOwn: ['A saját tartalmadat nem jelentheted.'],
	errorReportHandled: ['Ezt a jelentést már kezelték.'],
	menuReport: ['Jelentés'],
	menuModDelete: ['Törlés (moderátor)'],
	menuModerateUser: ['Felhasználó moderálása…'],
	modDeletePostBody: ['A bejegyzés mindenki elől eltűnik. A művelet bekerül a naplóba.'],
	modDeleteCommentBody: ['A komment mindenki elől eltűnik. A művelet bekerül a naplóba.'],
	reportTitlePost: ['Bejegyzés jelentése'],
	reportTitleComment: ['Komment jelentése'],
	reportReasonNsfw: ['NSFW tartalom'],
	reportReasonSpam: ['Spam'],
	reportReasonHarassment: ['Zaklatás'],
	reportReasonOther: ['Egyéb'],
	reportNote: ['Részletek (nem kötelező)'],
	reportNoteRequired: ['Írd le a problémát'],
	reportSend: ['Jelentés küldése'],
	reportThanks: ['Köszönjük, a moderátorok megkapták a jelentést.'],
	modUserTitle: ['Moderálás: ', ['name']],
	modCanPostPublic: ['Posztolhat a Mindenki feedbe'],
	modBanSection: ['Posztolási tiltás'],
	modBanDuration: ['Időtartam'],
	modBan30d: ['30 nap'],
	modBanPermanent: ['Végleges'],
	modBanReason: ['Indok (a felhasználó látja)'],
	modBanApply: ['Posztolás tiltása'],
	modUnban: ['Tiltás feloldása'],
	modBannedUntil: ['Tiltva eddig: ', ['date'], '. Indok: ', ['reason']],
	modBannedForever: ['Véglegesen tiltva. Indok: ', ['reason']],
	modNotBanned: ['Nincs tiltva.'],
	modSaved: ['Mentve.'],
	adminTitle: ['Moderáció'],
	adminTabReports: ['Jelentések'],
	adminTabUsers: ['Felhasználók'],
	adminTabSettings: ['Beállítások'],
	adminTabLog: ['Napló'],
	adminStatusOpen: ['Nyitott'],
	adminStatusResolved: ['Megoldott'],
	adminStatusDismissed: ['Elutasított'],
	adminNoReports: ['Nincs itt jelentés.'],
	adminReportedBy: ['Jelentette'],
	adminAuthor: ['Szerző'],
	adminOpenReports: [['count'], ' nyitott jelentés'],
	adminContentDeleted: ['A tartalmat törölték.'],
	adminDeleteContent: ['Tartalom törlése'],
	adminDismiss: ['Elutasítás'],
	adminResolve: ['Megoldva'],
	adminOpenPost: ['Bejegyzés megnyitása'],
	adminUsersEmpty: ['Senkinek nincs külön joga vagy tiltása.'],
	adminUserIdPlaceholder: ['Felhasználó ID'],
	adminUserOpen: ['Megnyitás'],
	adminSettingHint: ['Alapérték: ', ['value'], ' · megengedett: ', ['min'], '–', ['max']],
	adminSettingReset: ['Visszaállítás'],
	adminLogEmpty: ['Még nincs naplóbejegyzés.'],
	settingPostMaxLength: ['Poszt hossza (karakter)'],
	settingCommentMaxLength: ['Komment hossza (karakter)'],
	settingMaxMedia: ['Kép posztonként'],
	settingMaxRevisions: ['Megőrzött verzió posztonként'],
	settingPollOptionMaxLength: ['Szavazás-opció hossza'],
	settingRatePosts: ['Poszt óránként'],
	settingRateComments: ['Komment 10 percenként'],
	settingRateLikes: ['Like percenként'],
	settingRateEdits: ['Szerkesztés óránként'],
	settingRateVotes: ['Szavazat óránként'],
	settingRateReports: ['Jelentés óránként'],
	actionDeletePost: ['Bejegyzést törölt'],
	actionDeleteComment: ['Kommentet törölt'],
	actionGrantPublic: ['Engedélyezte a Mindenki-posztolást'],
	actionRevokePublic: ['Visszavonta a Mindenki-posztolást'],
	actionBan: ['Letiltotta a posztolásról'],
	actionUnban: ['Feloldotta a posztolási tiltást'],
	actionUpdateSettings: ['Módosította a beállításokat'],
	actionResolveReport: ['Megoldottnak jelölt egy jelentést'],
	actionDismissReport: ['Elutasított egy jelentést'],
	adminTargetComment: ['Komment'],
};
