// SPDX-License-Identifier: AGPL-3.0-or-later

import {Routes} from '@app/app/Routes';
import RuntimeConfig from '@app/features/app/state/RuntimeConfig';
import * as RouterUtils from '@app/features/navigation/utils/RouterUtils';
import Relationships from '@app/features/relationship/state/Relationships';
import {type CommentPolicy, SocialApiError, type SocialPostingBan} from '@app/features/soverix_social/api/SocialApi';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialUsers} from '@app/features/soverix_social/state/SocialUsers';
import {Avatar} from '@app/features/ui/components/Avatar';
import Users from '@app/features/user/state/Users';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import type {I18n} from '@lingui/core';
import {useLingui} from '@lingui/react/macro';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect} from 'react';

/** Query parameters of `/channels/@social`: `?post=<id>` (single post) and `?user=<id>` (wall). */
export const SOCIAL_POST_PARAM = 'post';
export const SOCIAL_USER_PARAM = 'user';
/** `?view=admin`: the Social admin page. */
export const SOCIAL_VIEW_PARAM = 'view';

/**
 * Shareable link of a post. Always on the instance's web origin: in the desktop app the page
 * origin is `fluxer-app://app`, which nobody else can open.
 */
export function socialPostUrl(postId: string): string {
	const configured = RuntimeConfig.getSnapshotOrNull()?.webAppEndpoint;
	let origin = window.location.origin;
	try {
		if (configured) origin = new URL(configured).origin;
	} catch {}
	return `${origin}${Routes.SOCIAL}?${SOCIAL_POST_PARAM}=${encodeURIComponent(postId)}`;
}

export function openSocialFeed(): void {
	RouterUtils.transitionTo(Routes.SOCIAL);
}

export function openSocialWall(userId: string): void {
	RouterUtils.transitionTo(`${Routes.SOCIAL}?${SOCIAL_USER_PARAM}=${encodeURIComponent(userId)}`);
}

export function openSocialPost(postId: string): void {
	RouterUtils.transitionTo(`${Routes.SOCIAL}?${SOCIAL_POST_PARAM}=${encodeURIComponent(postId)}`);
}

/**
 * Users the viewer blocked in Fluxer. Social only learns about a new block when its relationship
 * cache expires; until then the client hides their posts and comments itself.
 */
export function isBlockedByMe(userId: string | null): boolean {
	return userId !== null && Relationships.isBlocked(userId);
}

export function describeSocialError(i18n: I18n, error: unknown, limits?: {maxLength?: number}): string {
	if (!(error instanceof SocialApiError)) return i18n._(S.errorGeneric);
	switch (error.code) {
		case 'RATE_LIMITED':
		case 'MEDIA_BUSY':
			return i18n._(S.errorRateLimited);
		case 'IMAGE_TOO_MANY_PIXELS':
			return typeof error.body.max_pixels === 'number'
				? i18n._(S.errorImageTooManyPixels, {mp: Math.floor(error.body.max_pixels / 1_000_000)})
				: i18n._(S.errorImageType);
		case 'PAYLOAD_TOO_LARGE':
			return i18n._(S.errorPayloadTooLarge);
		case 'POST_UNAVAILABLE':
			return i18n._(S.errorUnavailable);
		case 'EDIT_LIMIT_REACHED':
			return typeof error.body.max_revisions === 'number'
				? i18n._(S.errorEditLimit, {max: error.body.max_revisions})
				: i18n._(S.errorGeneric);
		case 'UNSUPPORTED_MEDIA':
			return i18n._(S.errorImageType);
		case 'POLL_CLOSED':
			return i18n._(S.errorPollClosed);
		case 'POLL_HAS_VOTES':
			return i18n._(S.pollLocked);
		case 'POSTING_BANNED':
			return i18n._(S.errorPostingBanned);
		case 'PUBLIC_POSTING_NOT_ALLOWED':
			return i18n._(S.errorPublicNotAllowed);
		case 'CANNOT_BAN_OWNER':
			return i18n._(S.errorCannotBanOwner);
		case 'ADMIN_BAN_REQUIRES_OWNER':
			return i18n._(S.errorAdminBanRequiresOwner);
		case 'CANNOT_REPORT_OWN':
			return i18n._(S.errorCannotReportOwn);
		case 'REPORT_ALREADY_HANDLED':
			return i18n._(S.errorReportHandled);
		case 'VALIDATION_FAILED': {
			const field = typeof error.body.field === 'string' ? error.body.field : '';
			if (field === 'poll.ends_at') {
				const minutes = Number(error.body.min_duration_seconds ?? 300) / 60;
				const days = Number(error.body.max_duration_seconds ?? 30 * 86_400) / 86_400;
				return i18n._(S.pollDeadlineInvalid, {minutes, days});
			}
			if (field === 'poll.options' && typeof error.body.min_items === 'number') {
				return i18n._(S.pollNeedsOptions, {min: error.body.min_items});
			}
			if (field.startsWith('poll.options.') && typeof error.body.max_length !== 'number') {
				return i18n._(S.errorPollOptions);
			}
			const max = error.body.max_length ?? limits?.maxLength;
			if (typeof max === 'number') return i18n._(S.errorTooLong, {max});
			if (typeof error.body.max_items === 'number') return i18n._(S.errorTooManyImages, {max: error.body.max_items});
			return i18n._(S.errorGeneric);
		}
		default:
			return i18n._(S.errorGeneric);
	}
}

/** Short relative time ("5 minutes ago"), localised by the browser. */
export function formatRelative(locale: string, iso: string, now = Date.now()): string {
	const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
	const rtf = new Intl.RelativeTimeFormat(locale, {numeric: 'auto'});
	const abs = Math.abs(seconds);
	if (abs < 60) return rtf.format(seconds, 'second');
	if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute');
	if (abs < 86_400) return rtf.format(Math.round(seconds / 3600), 'hour');
	if (abs < 7 * 86_400) return rtf.format(Math.round(seconds / 86_400), 'day');
	return new Intl.DateTimeFormat(locale, {dateStyle: 'medium'}).format(new Date(iso));
}

export function formatAbsolute(locale: string, iso: string): string {
	return new Intl.DateTimeFormat(locale, {dateStyle: 'full', timeStyle: 'short'}).format(new Date(iso));
}

/** "Until <date>. Reason: …" for the banned user; `admin` words it for the moderator. */
export function describeBan(i18n: I18n, ban: SocialPostingBan, admin = false): string {
	if (ban.until === null) {
		return i18n._(admin ? S.modBannedForever : S.postingBannedForever, {reason: ban.reason});
	}
	return i18n._(admin ? S.modBannedUntil : S.postingBannedUntil, {
		date: formatAbsolute(i18n.locale, ban.until),
		reason: ban.reason,
	});
}

export const SocialUserName = observer(({userId}: {userId: string}) => {
	const {i18n} = useLingui();
	useEffect(() => SocialUsers.ensure([userId]), [userId]);
	const user = Users.getUser(userId);
	return (
		<span className={styles.userName} data-flx="soverix-social.social-user-name.user-name">
			{user ? NicknameUtils.getDisplayName(user) : i18n._(S.unknownUser)}
		</span>
	);
});

/** Name or avatar that opens the user's Social wall. */
export const SocialProfileLink = ({
	userId,
	className,
	children,
}: {
	userId: string;
	className?: string;
	children: React.ReactNode;
}) => {
	const {i18n} = useLingui();
	return (
		<button
			type="button"
			className={clsx(styles.profileLink, className)}
			onClick={() => openSocialWall(userId)}
			title={i18n._(S.showPosts)}
			data-flx="soverix-social.social-profile-link.profile-link"
		>
			{children}
		</button>
	);
};

export const SocialAvatar = observer(({userId, size}: {userId: string; size: number}) => {
	useEffect(() => SocialUsers.ensure([userId]), [userId]);
	const user = Users.getUser(userId);
	if (!user) {
		return (
			<div
				className={styles.avatarPlaceholder}
				style={{width: size, height: size}}
				data-flx="soverix-social.social-avatar.avatar-placeholder"
			/>
		);
	}
	return <Avatar user={user} size={size} data-flx="soverix-social.social-avatar.avatar" />;
});

export const SocialCommentPolicySelect = ({
	value,
	onChange,
}: {
	value: CommentPolicy;
	onChange: (policy: CommentPolicy) => void;
}) => {
	const {i18n} = useLingui();
	return (
		<label className={styles.policyLabel} data-flx="soverix-social.social-comment-policy-select.policy-label">
			<span data-flx="soverix-social.social-comment-policy-select.span">{i18n._(S.composerCommentPolicy)}</span>
			<select
				className={styles.select}
				value={value}
				onChange={(event) => onChange(event.target.value as CommentPolicy)}
				data-flx="soverix-social.social-comment-policy-select.select"
			>
				<option value="everyone" data-flx="soverix-social.social-comment-policy-select.option.everyone">
					{i18n._(S.policyEveryone)}
				</option>
				<option value="friends" data-flx="soverix-social.social-comment-policy-select.option.friends">
					{i18n._(S.policyFriends)}
				</option>
				<option value="nobody" data-flx="soverix-social.social-comment-policy-select.option.nobody">
					{i18n._(S.policyNobody)}
				</option>
			</select>
		</label>
	);
};
