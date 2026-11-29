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
	feedTabEveryone: msg({id: 'soverix.social.feed.tab_everyone', message: 'Everyone'}),
	feedTabFriends: msg({id: 'soverix.social.feed.tab_friends', message: 'Friends'}),
	feedTabs: msg({id: 'soverix.social.feed.tabs', message: 'Feed'}),
	feedEveryoneEmptyDescription: msg({
		id: 'soverix.social.feed.everyone_empty',
		message: "Public posts on Soverix and your friends' posts show up here.",
	}),
	composerVisibility: msg({id: 'soverix.social.composer.visibility', message: 'Visible to'}),
	visibilityFriends: msg({id: 'soverix.social.visibility.friends', message: 'Your friends'}),
	visibilityPublic: msg({id: 'soverix.social.visibility.public', message: 'Everyone'}),
	postPublic: msg({id: 'soverix.social.post.public', message: 'Visible to everyone'}),
	addEmoji: msg({id: 'soverix.social.composer.add_emoji', message: 'Add emoji'}),
	postingBannedTitle: msg({id: 'soverix.social.ban.title', message: 'You cannot post on Social'}),
	postingBannedUntil: msg({id: 'soverix.social.ban.until', message: 'Until {date}. Reason: {reason}'}),
	postingBannedForever: msg({id: 'soverix.social.ban.forever', message: 'Permanently. Reason: {reason}'}),
	errorPostingBanned: msg({id: 'soverix.social.error.posting_banned', message: 'You cannot post on Social right now.'}),
	errorPublicNotAllowed: msg({
		id: 'soverix.social.error.public_not_allowed',
		message: 'Only staff and invited users can post to Everyone.',
	}),
	errorCannotReportOwn: msg({
		id: 'soverix.social.error.cannot_report_own',
		message: 'You cannot report your own content.',
	}),
	errorReportHandled: msg({
		id: 'soverix.social.error.report_handled',
		message: 'This report has already been handled.',
	}),
	menuReport: msg({id: 'soverix.social.menu.report', message: 'Report'}),
	menuModDelete: msg({id: 'soverix.social.menu.mod_delete', message: 'Delete (moderator)'}),
	menuModerateUser: msg({id: 'soverix.social.menu.moderate_user', message: 'Moderate user…'}),
	modDeletePostBody: msg({
		id: 'soverix.social.mod.delete_post_body',
		message: 'The post disappears for everyone. The action is logged.',
	}),
	modDeleteCommentBody: msg({
		id: 'soverix.social.mod.delete_comment_body',
		message: 'The comment disappears for everyone. The action is logged.',
	}),
	reportTitlePost: msg({id: 'soverix.social.report.title_post', message: 'Report post'}),
	reportTitleComment: msg({id: 'soverix.social.report.title_comment', message: 'Report comment'}),
	reportReasonNsfw: msg({id: 'soverix.social.report.reason_nsfw', message: 'NSFW content'}),
	reportReasonSpam: msg({id: 'soverix.social.report.reason_spam', message: 'Spam'}),
	reportReasonHarassment: msg({id: 'soverix.social.report.reason_harassment', message: 'Harassment'}),
	reportReasonOther: msg({id: 'soverix.social.report.reason_other', message: 'Other'}),
	reportNote: msg({id: 'soverix.social.report.note', message: 'Details (optional)'}),
	reportNoteRequired: msg({id: 'soverix.social.report.note_required', message: 'Describe the problem'}),
	reportSend: msg({id: 'soverix.social.report.send', message: 'Send report'}),
	reportThanks: msg({id: 'soverix.social.report.thanks', message: 'Thanks, the moderators got your report.'}),
	modUserTitle: msg({id: 'soverix.social.mod.user_title', message: 'Moderate {name}'}),
	modCanPostPublic: msg({id: 'soverix.social.mod.can_post_public', message: 'Can post to Everyone'}),
	modBanSection: msg({id: 'soverix.social.mod.ban_section', message: 'Posting ban'}),
	modBanDuration: msg({id: 'soverix.social.mod.ban_duration', message: 'Duration'}),
	modBan30d: msg({id: 'soverix.social.mod.ban_30d', message: '30 days'}),
	modBanPermanent: msg({id: 'soverix.social.mod.ban_permanent', message: 'Permanent'}),
	modBanReason: msg({id: 'soverix.social.mod.ban_reason', message: 'Reason (the user sees it)'}),
	modBanApply: msg({id: 'soverix.social.mod.ban_apply', message: 'Ban from posting'}),
	modUnban: msg({id: 'soverix.social.mod.unban', message: 'Lift the ban'}),
	modBannedUntil: msg({id: 'soverix.social.mod.banned_until', message: 'Banned until {date}. Reason: {reason}'}),
	modBannedForever: msg({id: 'soverix.social.mod.banned_forever', message: 'Banned permanently. Reason: {reason}'}),
	modNotBanned: msg({id: 'soverix.social.mod.not_banned', message: 'Not banned.'}),
	modSaved: msg({id: 'soverix.social.mod.saved', message: 'Saved.'}),
	adminTitle: msg({id: 'soverix.social.admin.title', message: 'Moderation'}),
	adminTabReports: msg({id: 'soverix.social.admin.tab_reports', message: 'Reports'}),
	adminTabUsers: msg({id: 'soverix.social.admin.tab_users', message: 'Users'}),
	adminTabSettings: msg({id: 'soverix.social.admin.tab_settings', message: 'Settings'}),
	adminTabLog: msg({id: 'soverix.social.admin.tab_log', message: 'Log'}),
	adminStatusOpen: msg({id: 'soverix.social.admin.status_open', message: 'Open'}),
	adminStatusResolved: msg({id: 'soverix.social.admin.status_resolved', message: 'Resolved'}),
	adminStatusDismissed: msg({id: 'soverix.social.admin.status_dismissed', message: 'Dismissed'}),
	adminNoReports: msg({id: 'soverix.social.admin.no_reports', message: 'No reports here.'}),
	adminReportedBy: msg({id: 'soverix.social.admin.reported_by', message: 'Reported by'}),
	adminAuthor: msg({id: 'soverix.social.admin.author', message: 'Author'}),
	adminOpenReports: msg({
		id: 'soverix.social.admin.open_reports',
		message: '{count, plural, one {# open report} other {# open reports}}',
	}),
	adminContentDeleted: msg({id: 'soverix.social.admin.content_deleted', message: 'The content has been deleted.'}),
	adminDeleteContent: msg({id: 'soverix.social.admin.delete_content', message: 'Delete content'}),
	adminDismiss: msg({id: 'soverix.social.admin.dismiss', message: 'Dismiss'}),
	adminResolve: msg({id: 'soverix.social.admin.resolve', message: 'Mark resolved'}),
	adminOpenPost: msg({id: 'soverix.social.admin.open_post', message: 'Open post'}),
	adminUsersEmpty: msg({id: 'soverix.social.admin.users_empty', message: 'Nobody has a grant or a ban.'}),
	adminUserIdPlaceholder: msg({id: 'soverix.social.admin.user_id', message: 'User ID'}),
	adminUserOpen: msg({id: 'soverix.social.admin.user_open', message: 'Open'}),
	adminSettingHint: msg({id: 'soverix.social.admin.setting_hint', message: 'Default: {value} · allowed: {min}–{max}'}),
	adminSettingReset: msg({id: 'soverix.social.admin.setting_reset', message: 'Reset'}),
	adminLogEmpty: msg({id: 'soverix.social.admin.log_empty', message: 'Nothing logged yet.'}),
	settingPostMaxLength: msg({id: 'soverix.social.setting.post_max_length', message: 'Post length (characters)'}),
	settingCommentMaxLength: msg({
		id: 'soverix.social.setting.comment_max_length',
		message: 'Comment length (characters)',
	}),
	settingMaxMedia: msg({id: 'soverix.social.setting.max_media', message: 'Images per post'}),
	settingMaxRevisions: msg({id: 'soverix.social.setting.max_revisions', message: 'Versions kept per post'}),
	settingPollOptionMaxLength: msg({id: 'soverix.social.setting.poll_option_max_length', message: 'Poll option length'}),
	settingRatePosts: msg({id: 'soverix.social.setting.rate_posts', message: 'Posts per hour'}),
	settingRateComments: msg({id: 'soverix.social.setting.rate_comments', message: 'Comments per 10 minutes'}),
	settingRateLikes: msg({id: 'soverix.social.setting.rate_likes', message: 'Likes per minute'}),
	settingRateEdits: msg({id: 'soverix.social.setting.rate_edits', message: 'Edits per hour'}),
	settingRateVotes: msg({id: 'soverix.social.setting.rate_votes', message: 'Votes per hour'}),
	settingRateReports: msg({id: 'soverix.social.setting.rate_reports', message: 'Reports per hour'}),
	actionDeletePost: msg({id: 'soverix.social.action.delete_post', message: 'Deleted a post'}),
	actionDeleteComment: msg({id: 'soverix.social.action.delete_comment', message: 'Deleted a comment'}),
	actionGrantPublic: msg({id: 'soverix.social.action.grant_public', message: 'Allowed posting to Everyone'}),
	actionRevokePublic: msg({id: 'soverix.social.action.revoke_public', message: 'Revoked posting to Everyone'}),
	actionBan: msg({id: 'soverix.social.action.ban', message: 'Banned from posting'}),
	actionUnban: msg({id: 'soverix.social.action.unban', message: 'Lifted a posting ban'}),
	actionUpdateSettings: msg({id: 'soverix.social.action.update_settings', message: 'Changed settings'}),
	actionResolveReport: msg({id: 'soverix.social.action.resolve_report', message: 'Resolved a report'}),
	actionDismissReport: msg({id: 'soverix.social.action.dismiss_report', message: 'Dismissed a report'}),
	adminTargetComment: msg({id: 'soverix.social.admin.target_comment', message: 'Comment'}),
	adminCategory: msg({id: 'soverix.social.admin.category', message: 'Social moderation'}),
	adminReportsDescription: msg({
		id: 'soverix.social.admin.reports_description',
		message: 'Posts and comments people reported.',
	}),
	adminUsersDescription: msg({
		id: 'soverix.social.admin.users_description',
		message: 'Posting to Everyone and posting bans.',
	}),
	adminSettingsDescription: msg({
		id: 'soverix.social.admin.settings_description',
		message: 'Social limits. A change applies at once.',
	}),
	adminLogDescription: msg({
		id: 'soverix.social.admin.log_description',
		message: 'Every moderator action, newest first.',
	}),
	adminNoOpenReports: msg({id: 'soverix.social.admin.no_open_reports', message: 'No open reports 🎉'}),
	adminNoOpenReportsHint: msg({
		id: 'soverix.social.admin.no_open_reports_hint',
		message: 'When someone reports a post or a comment, it shows up here.',
	}),
	adminNoResolvedReports: msg({id: 'soverix.social.admin.no_resolved_reports', message: 'No resolved reports yet.'}),
	adminNoDismissedReports: msg({id: 'soverix.social.admin.no_dismissed_reports', message: 'No dismissed reports yet.'}),
	adminShowMore: msg({id: 'soverix.social.admin.show_more', message: 'More'}),
	adminShowLess: msg({id: 'soverix.social.admin.show_less', message: 'Less'}),
	adminUsersSearch: msg({id: 'soverix.social.admin.users_search', message: 'Search by name or ID'}),
	adminUsersOpenId: msg({id: 'soverix.social.admin.users_open_id', message: 'Open ID {id}'}),
	adminUsersNoMatch: msg({
		id: 'soverix.social.admin.users_no_match',
		message: 'No match among the listed and known users. An ID opens anyone.',
	}),
	adminBadgePublic: msg({id: 'soverix.social.admin.badge_public', message: 'Everyone'}),
	adminBadgeBannedUntil: msg({id: 'soverix.social.admin.badge_banned_until', message: 'Banned until {date}'}),
	adminBadgeBannedForever: msg({id: 'soverix.social.admin.badge_banned_forever', message: 'Banned · permanent'}),
	adminSectionContent: msg({id: 'soverix.social.admin.section_content', message: 'Content'}),
	adminSectionContentDescription: msg({
		id: 'soverix.social.admin.section_content_description',
		message: 'Lengths and sizes of posts and comments.',
	}),
	adminSectionLimits: msg({id: 'soverix.social.admin.section_limits', message: 'Rate limits'}),
	adminSectionLimitsDescription: msg({
		id: 'soverix.social.admin.section_limits_description',
		message: 'How often one user may do something.',
	}),
	unitCharacters: msg({id: 'soverix.social.unit.characters', message: 'characters'}),
	unitCount: msg({id: 'soverix.social.unit.count', message: 'pcs'}),
	unitPerHour: msg({id: 'soverix.social.unit.per_hour', message: '/ hour'}),
	unitPer10Minutes: msg({id: 'soverix.social.unit.per_10_minutes', message: '/ 10 min'}),
	unitPerMinute: msg({id: 'soverix.social.unit.per_minute', message: '/ minute'}),
	adminModified: msg({id: 'soverix.social.admin.modified', message: 'modified'}),
	adminResetToDefault: msg({id: 'soverix.social.admin.reset_to_default', message: 'Reset to default ({value})'}),
	adminSettingInvalid: msg({id: 'soverix.social.admin.setting_invalid', message: 'Allowed: {min}–{max}'}),
	adminSettingDefault: msg({
		id: 'soverix.social.admin.setting_default',
		message: 'Default: {value} · allowed: {min}–{max}',
	}),
	adminLogFilterAction: msg({id: 'soverix.social.admin.log_filter_action', message: 'Action'}),
	adminLogFilterActor: msg({id: 'soverix.social.admin.log_filter_actor', message: 'Admin'}),
	adminLogAllActions: msg({id: 'soverix.social.admin.log_all_actions', message: 'All actions'}),
	adminLogAllActors: msg({id: 'soverix.social.admin.log_all_actors', message: 'All admins'}),
	logDeletes: msg({id: 'soverix.social.log.deletes', message: 'Deletions'}),
	logBans: msg({id: 'soverix.social.log.bans', message: 'Bans'}),
	logUnbans: msg({id: 'soverix.social.log.unbans', message: 'Lifted bans'}),
	logPublic: msg({id: 'soverix.social.log.public', message: 'Everyone rights'}),
	logSettings: msg({id: 'soverix.social.log.settings', message: 'Settings'}),
	logReports: msg({id: 'soverix.social.log.reports', message: 'Report handling'}),
	logChangePublicOn: msg({id: 'soverix.social.log.change_public_on', message: 'Everyone: off → on'}),
	logChangePublicOff: msg({id: 'soverix.social.log.change_public_off', message: 'Everyone: on → off'}),
	logChangeBan: msg({id: 'soverix.social.log.change_ban', message: 'Ban: {duration}'}),
	logChangeSetting: msg({id: 'soverix.social.log.change_setting', message: '{setting}: {from} → {to}'}),
	logTargetPost: msg({id: 'soverix.social.log.target_post', message: 'post {id}'}),
	logTargetComment: msg({id: 'soverix.social.log.target_comment', message: 'comment {id}'}),
	logReason: msg({id: 'soverix.social.log.reason', message: 'Reason: {reason}'}),
	adminHandled: msg({id: 'soverix.social.admin.handled', message: '{status} by'}),
	errorCannotBanOwner: msg({id: 'soverix.social.error.cannot_ban_owner', message: 'Owners cannot be banned.'}),
	errorAdminBanRequiresOwner: msg({
		id: 'soverix.social.error.admin_ban_requires_owner',
		message: 'Only an owner can ban or unban an admin.',
	}),
	roleOwner: msg({id: 'soverix.social.role.owner', message: 'Owner'}),
	roleAdmin: msg({id: 'soverix.social.role.admin', message: 'Admin'}),
	modDemotePublic: msg({
		id: 'soverix.social.mod.demote_public',
		message: 'When turning it off, make their public posts friends-only',
	}),
	actionBanDenied: msg({id: 'soverix.social.action.ban_denied', message: 'Tried to change a ban (refused)'}),
	logChangeDemoted: msg({id: 'soverix.social.log.change_demoted', message: '{count} public posts became friends-only'}),
	settingRateModeration: msg({id: 'soverix.social.setting.rate_moderation', message: 'Admin actions per hour'}),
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
