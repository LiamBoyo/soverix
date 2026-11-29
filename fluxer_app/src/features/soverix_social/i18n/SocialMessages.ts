// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	EN_CATALOG,
	HU_CATALOG,
	type SocialCatalog,
	type SocialKey,
} from '@app/features/soverix_social/i18n/SocialCatalogs';
import {i18n, type MessageDescriptor, type Messages} from '@lingui/core';
import {msg} from '@lingui/core/macro';

/**
 * Soverix Social strings. They use explicit `soverix.social.*` ids and ship their own
 * compiled catalogs (SocialCatalogs.ts) instead of the upstream .po files, so upstream
 * merges never touch them. The `satisfies` below keeps these keys and the catalogs in sync.
 */
export const S = {
	navLabel: msg({id: 'soverix.social.nav.label', message: 'Social', comment: 'Sidebar entry for the Social feed.'}),
	pageTitle: msg({id: 'soverix.social.page.title', message: 'Social', comment: 'Header of the Social page.'}),
	refresh: msg({id: 'soverix.social.page.refresh', message: 'Refresh'}),
	composerPlaceholder: msg({id: 'soverix.social.composer.placeholder', message: "What's new with you?"}),
	composerPost: msg({id: 'soverix.social.composer.post', message: 'Post'}),
	composerAddImage: msg({id: 'soverix.social.composer.add_image', message: 'Add image'}),
	composerRemoveImage: msg({id: 'soverix.social.composer.remove_image', message: 'Remove image'}),
	composerAudience: msg({id: 'soverix.social.composer.audience', message: 'Visible to your friends'}),
	composerCommentPolicy: msg({id: 'soverix.social.composer.comment_policy', message: 'Who can comment'}),
	policyEveryone: msg({id: 'soverix.social.policy.everyone', message: 'Everyone who can see it'}),
	policyFriends: msg({id: 'soverix.social.policy.friends', message: 'Only my friends'}),
	policyNobody: msg({id: 'soverix.social.policy.nobody', message: 'Nobody else'}),
	feedEmptyTitle: msg({id: 'soverix.social.feed.empty_title', message: 'Nothing here yet'}),
	feedEmptyDescription: msg({
		id: 'soverix.social.feed.empty_description',
		message: 'Posts from you and your friends show up here.',
	}),
	feedLoadMore: msg({id: 'soverix.social.feed.load_more', message: 'Load more'}),
	feedEnd: msg({id: 'soverix.social.feed.end', message: "You're all caught up."}),
	feedError: msg({id: 'soverix.social.feed.error', message: 'Social could not be loaded.'}),
	notEnabledTitle: msg({
		id: 'soverix.social.access.not_enabled_title',
		message: 'Social is in closed beta',
		comment: 'Shown when the account is not on the Social beta list.',
	}),
	notEnabledDescription: msg({
		id: 'soverix.social.access.not_enabled_description',
		message: "Social isn't available for your account yet.",
	}),
	retry: msg({id: 'soverix.social.retry', message: 'Try again'}),
	like: msg({id: 'soverix.social.post.like', message: 'Like'}),
	unlike: msg({id: 'soverix.social.post.unlike', message: 'Remove like'}),
	likeCount: msg({id: 'soverix.social.post.like_count', message: '{count, plural, one {# like} other {# likes}}'}),
	commentCount: msg({
		id: 'soverix.social.post.comment_count',
		message: '{count, plural, one {# comment} other {# comments}}',
	}),
	likedBy: msg({id: 'soverix.social.post.liked_by', message: 'Liked by'}),
	deletePost: msg({id: 'soverix.social.post.delete', message: 'Delete post'}),
	deletePostTitle: msg({id: 'soverix.social.post.delete_title', message: 'Delete this post?'}),
	deletePostBody: msg({
		id: 'soverix.social.post.delete_body',
		message: 'The post, its images, likes and comments will disappear for everyone. This cannot be undone.',
	}),
	delete: msg({id: 'soverix.social.delete', message: 'Delete'}),
	commentsDisabled: msg({id: 'soverix.social.post.comments_disabled', message: 'Comments are turned off.'}),
	commentPlaceholder: msg({id: 'soverix.social.comment.placeholder', message: 'Write a comment…'}),
	replyPlaceholder: msg({id: 'soverix.social.comment.reply_placeholder', message: 'Write a reply…'}),
	send: msg({id: 'soverix.social.comment.send', message: 'Send'}),
	reply: msg({id: 'soverix.social.comment.reply', message: 'Reply'}),
	deleteComment: msg({id: 'soverix.social.comment.delete', message: 'Delete comment'}),
	commentDeleted: msg({id: 'soverix.social.comment.deleted', message: 'Deleted comment'}),
	commentUnavailable: msg({id: 'soverix.social.comment.unavailable', message: 'This comment is not available'}),
	showMoreReplies: msg({
		id: 'soverix.social.comment.more_replies',
		message: '{count, plural, one {Show # more reply} other {Show # more replies}}',
	}),
	loadMoreComments: msg({id: 'soverix.social.comment.load_more', message: 'Load more comments'}),
	errorGeneric: msg({id: 'soverix.social.error.generic', message: 'Something went wrong.'}),
	errorTooLong: msg({id: 'soverix.social.error.too_long', message: 'Too long: at most {max} characters.'}),
	errorRateLimited: msg({
		id: 'soverix.social.error.rate_limited',
		message: 'Slow down a little and try again shortly.',
	}),
	errorUnavailable: msg({id: 'soverix.social.error.unavailable', message: 'This post is not available.'}),
	errorImageTooLarge: msg({
		id: 'soverix.social.error.image_too_large',
		message: 'The image is too large (max {size} MB).',
	}),
	errorImageType: msg({id: 'soverix.social.error.image_type', message: 'This file type is not supported.'}),
	errorImageTooManyPixels: msg({
		id: 'soverix.social.error.image_too_many_pixels',
		message: 'The image resolution is too high (max {mp} megapixels).',
	}),
	errorPayloadTooLarge: msg({id: 'soverix.social.error.payload_too_large', message: 'This is too large to send.'}),
	errorTooManyImages: msg({id: 'soverix.social.error.too_many_images', message: 'At most {max} images per post.'}),
	editPost: msg({id: 'soverix.social.post.edit', message: 'Edit post'}),
	edited: msg({
		id: 'soverix.social.post.edited',
		message: 'edited',
		comment: 'Label after the post time when the post was edited; opens the edit history.',
	}),
	editedAt: msg({id: 'soverix.social.post.edited_at', message: 'Edited {date}. Show the edit history'}),
	save: msg({id: 'soverix.social.save', message: 'Save'}),
	cancel: msg({id: 'soverix.social.cancel', message: 'Cancel'}),
	historyTitle: msg({id: 'soverix.social.history.title', message: 'Edit history'}),
	historyVersion: msg({id: 'soverix.social.history.version', message: 'Version {version}'}),
	historyCurrent: msg({id: 'soverix.social.history.current', message: 'Current'}),
	historyOriginal: msg({id: 'soverix.social.history.original', message: 'Original'}),
	historyEmptyBody: msg({id: 'soverix.social.history.empty_body', message: 'No text'}),
	close: msg({id: 'soverix.social.close', message: 'Close'}),
	errorEditLimit: msg({
		id: 'soverix.social.error.edit_limit',
		message: 'This post cannot be edited again (it keeps at most {max} earlier versions).',
	}),
	unknownUser: msg({id: 'soverix.social.unknown_user', message: 'Unknown user'}),
	moreOptions: msg({id: 'soverix.social.menu.more', message: 'More options'}),
	menuEdit: msg({id: 'soverix.social.menu.edit', message: 'Edit'}),
	menuCommentSettings: msg({id: 'soverix.social.menu.comment_settings', message: 'Comment settings'}),
	menuCopyLink: msg({id: 'soverix.social.menu.copy_link', message: 'Copy link'}),
	menuBlockUser: msg({id: 'soverix.social.menu.block_user', message: 'Block user'}),
	menuClosePoll: msg({id: 'soverix.social.menu.close_poll', message: 'Close poll'}),
	deleteCommentTitle: msg({id: 'soverix.social.comment.delete_title', message: 'Delete this comment?'}),
	deleteCommentBody: msg({
		id: 'soverix.social.comment.delete_body',
		message: 'The comment disappears for everyone; replies to it stay. This cannot be undone.',
	}),
	closePollTitle: msg({id: 'soverix.social.poll.close_title', message: 'Close the poll now?'}),
	closePollBody: msg({
		id: 'soverix.social.poll.close_body',
		message: 'Nobody can vote after this, and everyone sees the final results. This cannot be undone.',
	}),
	backToFeed: msg({id: 'soverix.social.view.back_to_feed', message: 'Back to the feed'}),
	singlePostTitle: msg({id: 'soverix.social.view.single_post', message: 'Post'}),
	wallEmpty: msg({id: 'soverix.social.view.wall_empty', message: 'No posts to show.'}),
	wallFriendsOnly: msg({
		id: 'soverix.social.view.wall_friends_only',
		message: 'You only see the posts of your friends.',
	}),
	viewProfile: msg({id: 'soverix.social.view.view_profile', message: 'View profile'}),
	showPosts: msg({id: 'soverix.social.view.show_posts', message: 'Show posts'}),
	composerAddPoll: msg({id: 'soverix.social.composer.add_poll', message: 'Add poll'}),
	composerRemovePoll: msg({id: 'soverix.social.composer.remove_poll', message: 'Remove poll'}),
	pollOptionPlaceholder: msg({id: 'soverix.social.poll.option_placeholder', message: 'Option {number}'}),
	pollAddOption: msg({id: 'soverix.social.poll.add_option', message: 'Add option'}),
	pollRemoveOption: msg({id: 'soverix.social.poll.remove_option', message: 'Remove option'}),
	pollMultiple: msg({id: 'soverix.social.poll.multiple', message: 'Allow multiple answers'}),
	pollShowVoters: msg({id: 'soverix.social.poll.show_voters', message: 'Show who voted for what'}),
	pollDuration: msg({id: 'soverix.social.poll.duration', message: 'Deadline'}),
	pollDurationNone: msg({id: 'soverix.social.poll.duration_none', message: 'None'}),
	pollDuration1h: msg({id: 'soverix.social.poll.duration_1h', message: '1 hour'}),
	pollDuration1d: msg({id: 'soverix.social.poll.duration_1d', message: '1 day'}),
	pollDuration3d: msg({id: 'soverix.social.poll.duration_3d', message: '3 days'}),
	pollDuration7d: msg({id: 'soverix.social.poll.duration_7d', message: '7 days'}),
	pollDurationCustom: msg({id: 'soverix.social.poll.duration_custom', message: 'Custom'}),
	pollDeadlineInvalid: msg({
		id: 'soverix.social.poll.deadline_invalid',
		message: 'Pick a time at least {minutes} minutes and at most {days} days from now.',
	}),
	pollNeedsOptions: msg({
		id: 'soverix.social.poll.needs_options',
		message: 'Fill in at least {min} different options.',
	}),
	pollVote: msg({id: 'soverix.social.poll.vote', message: 'Vote'}),
	pollVoterCount: msg({
		id: 'soverix.social.poll.voter_count',
		message: '{count, plural, one {# voter} other {# voters}}',
	}),
	pollEndsIn: msg({id: 'soverix.social.poll.ends_in', message: 'Ends {time}'}),
	pollFinal: msg({id: 'soverix.social.poll.final', message: 'Final results'}),
	pollClosedAt: msg({id: 'soverix.social.poll.closed_at', message: 'Closed {date}'}),
	pollResultsHidden: msg({id: 'soverix.social.poll.results_hidden', message: 'The results show after you vote.'}),
	pollVotersPublic: msg({id: 'soverix.social.poll.voters_public', message: 'Your vote is visible to others.'}),
	pollChangeVote: msg({id: 'soverix.social.poll.change_vote', message: 'Change vote'}),
	pollWithdraw: msg({id: 'soverix.social.poll.withdraw', message: 'Remove vote'}),
	pollYourChoice: msg({id: 'soverix.social.poll.your_choice', message: 'Your choice'}),
	pollMultipleHint: msg({id: 'soverix.social.poll.multiple_hint', message: 'You can choose more than one.'}),
	pollVotersOf: msg({id: 'soverix.social.poll.voters_of', message: 'Voted for “{option}”'}),
	pollShowVotersOf: msg({id: 'soverix.social.poll.show_voters_of', message: 'Show who voted for this'}),
	pollLocked: msg({
		id: 'soverix.social.poll.locked',
		message: 'The poll already has votes, so its options cannot change.',
	}),
	pollTitle: msg({id: 'soverix.social.poll.title', message: 'Poll'}),
	errorPollClosed: msg({id: 'soverix.social.error.poll_closed', message: 'The poll is already closed.'}),
	errorPollOptions: msg({
		id: 'soverix.social.error.poll_options',
		message: 'Every poll option must be filled in, and no two may be the same.',
	}),
} as const satisfies Record<SocialKey, MessageDescriptor>;

function toMessages(catalog: SocialCatalog): Messages {
	const messages: Messages = {};
	for (const key of Object.keys(S) as Array<keyof typeof S>) {
		messages[S[key].id as string] = catalog[key];
	}
	return messages;
}

const EN_MESSAGES = toMessages(EN_CATALOG);
const HU_MESSAGES = toMessages(HU_CATALOG);
const SENTINEL_ID = S.navLabel.id as string;

let installed = false;

/**
 * Merges the Social catalog into whatever locale is active, and again after every locale
 * switch (`loadAndActivate` replaces the locale's messages). `load` emits `change` itself;
 * the sentinel check stops that from looping.
 */
export function installSocialMessages(): void {
	if (installed) {
		return;
	}
	installed = true;
	const apply = () => {
		const locale = i18n.locale;
		if (!locale || Object.hasOwn(i18n.messages, SENTINEL_ID)) {
			return;
		}
		i18n.load(locale, locale === 'hu' || locale.startsWith('hu-') ? HU_MESSAGES : EN_MESSAGES);
	};
	i18n.on('change', apply);
	apply();
}

installSocialMessages();
