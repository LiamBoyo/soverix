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
	| 'unknownUser';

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
};
