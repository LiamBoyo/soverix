// SPDX-License-Identifier: AGPL-3.0-or-later

import {type CommentPolicy, SocialApiError} from '@app/features/soverix_social/api/SocialApi';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialUsers} from '@app/features/soverix_social/state/SocialUsers';
import {Avatar} from '@app/features/ui/components/Avatar';
import Users from '@app/features/user/state/Users';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import type {I18n} from '@lingui/core';
import {useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import {useEffect} from 'react';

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
		case 'VALIDATION_FAILED': {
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
