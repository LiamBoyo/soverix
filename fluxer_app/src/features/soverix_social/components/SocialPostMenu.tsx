// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import {showBlockUserConfirmation} from '@app/features/relationship/utils/RelationshipActionUtils';
import type {CommentPolicy, SocialComment, SocialPost} from '@app/features/soverix_social/api/SocialApi';
import {openModUserModal, openReportModal} from '@app/features/soverix_social/components/SocialModals';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {describeSocialError, socialPostUrl} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialFeed} from '@app/features/soverix_social/state/SocialFeed';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {
	BlockUserIcon,
	CopyLinkIcon,
	DeleteIcon,
	EditIcon,
	ReportMessageIcon,
} from '@app/features/ui/action_menu/ContextMenuIcons';
import {DataMenuRenderer} from '@app/features/ui/action_menu/DataMenuRenderer';
import * as ContextMenuCommands from '@app/features/ui/commands/ContextMenuCommands';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as TextCopyCommands from '@app/features/ui/commands/TextCopyCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {useContextMenuTrigger} from '@app/features/ui/hooks/useContextMenuTrigger';
import {MenuBottomSheet, type MenuGroupType} from '@app/features/ui/menu_bottom_sheet/MenuBottomSheet';
import MobileLayout from '@app/features/ui/state/MobileLayout';
import Users from '@app/features/user/state/Users';
import type {I18n} from '@lingui/core';
import {useLingui} from '@lingui/react/macro';
import {ChatCircleIcon, DotsThreeIcon, LockSimpleIcon, ShieldCheckIcon} from '@phosphor-icons/react';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useState} from 'react';

type BuildGroups = (i18n: I18n, onClose: () => void) => Array<MenuGroupType>;

/** Closes the menu (or bottom sheet) first, then runs the action, e.g. opening a modal. */
function afterClose(onClose: () => void, action: () => void): void {
	ModalCommands.runAfterBottomSheetClose(onClose, action);
}

function confirmDanger(options: {title: string; body: string; confirm: string; onConfirm: () => Promise<void>}): void {
	ModalCommands.push(
		modal(() => (
			<ConfirmModal
				title={options.title}
				description={options.body}
				primaryText={options.confirm}
				primaryVariant="danger"
				onPrimary={options.onConfirm}
				data-flx="soverix-social.social-post-menu.confirm-danger.confirm-modal"
			/>
		)),
	);
}

function blockItem(i18n: I18n, userId: string, onClose: () => void): MenuGroupType['items'][number] {
	const user = Users.getUser(userId);
	return {
		icon: <BlockUserIcon size={20} data-flx="soverix-social.social-post-menu.block-item.block-user-icon" />,
		label: i18n._(S.menuBlockUser),
		danger: true,
		// The Fluxer block modal needs the user; Social loads unknown users, so this is brief.
		disabled: !user,
		onClick: () => {
			if (!user) return;
			afterClose(onClose, () => showBlockUserConfirmation(i18n, user));
		},
	};
}

function reportItem(
	i18n: I18n,
	targetType: 'post' | 'comment',
	targetId: string,
	onClose: () => void,
): MenuGroupType['items'][number] {
	return {
		icon: <ReportMessageIcon size={20} data-flx="soverix-social.social-post-menu.report-item.report-message-icon" />,
		label: i18n._(S.menuReport),
		danger: true,
		onClick: () => afterClose(onClose, () => openReportModal(targetType, targetId)),
	};
}

/** Admin items for someone else's content: delete as moderator, open the user's rights. */
function moderatorItems(
	i18n: I18n,
	target: {type: 'post'; post: SocialPost} | {type: 'comment'; post: SocialPost; comment: SocialComment},
	authorId: string,
	onClose: () => void,
): MenuGroupType['items'] {
	if (SocialFeed.me?.is_admin !== true) return [];
	return [
		{
			icon: (
				<ShieldCheckIcon
					size={remFromPx(20)}
					data-flx="soverix-social.social-post-menu.moderator-items.shield-check-icon"
				/>
			),
			label: i18n._(S.menuModerateUser),
			onClick: () => afterClose(onClose, () => openModUserModal(authorId)),
		},
		{
			icon: <DeleteIcon size={20} data-flx="soverix-social.social-post-menu.moderator-items.delete-icon" />,
			label: i18n._(S.menuModDelete),
			danger: true,
			onClick: () =>
				afterClose(onClose, () =>
					confirmDanger({
						title: i18n._(target.type === 'post' ? S.deletePostTitle : S.deleteCommentTitle),
						body: i18n._(target.type === 'post' ? S.modDeletePostBody : S.modDeleteCommentBody),
						confirm: i18n._(S.delete),
						onConfirm: async () => {
							try {
								if (target.type === 'post') await SocialFeed.moderatorDeletePost(target.post.id);
								else await SocialFeed.moderatorDeleteComment(target.post.id, target.comment.id);
							} catch (error) {
								ToastCommands.error(describeSocialError(i18n, error));
							}
						},
					}),
				),
		},
	];
}

const POLICIES: ReadonlyArray<{value: CommentPolicy; label: typeof S.policyEveryone}> = [
	{value: 'everyone', label: S.policyEveryone},
	{value: 'friends', label: S.policyFriends},
	{value: 'nobody', label: S.policyNobody},
];

function postGroups(i18n: I18n, post: SocialPost, onEdit: () => void, onClose: () => void): Array<MenuGroupType> {
	const own = post.can_edit === true;
	const main: MenuGroupType['items'] = [];
	// A public post stays editable only while the author may post to Everyone (the service checks it too).
	const editable = own && (post.visibility !== 'public' || SocialFeed.me?.can_post_public === true);
	if (editable) {
		main.push({
			icon: <EditIcon size={20} data-flx="soverix-social.social-post-menu.post-groups.edit-icon" />,
			label: i18n._(S.menuEdit),
			onClick: () => {
				onClose();
				onEdit();
			},
		});
		main.push({
			icon: (
				<ChatCircleIcon size={remFromPx(20)} data-flx="soverix-social.social-post-menu.post-groups.chat-circle-icon" />
			),
			label: i18n._(S.menuCommentSettings),
			items: POLICIES.map((policy) => ({
				label: i18n._(policy.label),
				selected: post.comment_policy === policy.value,
				onSelect: () => {
					onClose();
					if (post.comment_policy === policy.value) return;
					// The PATCH treats a policy change alone as a setting, not a new version.
					SocialFeed.editPost(post.id, {comment_policy: policy.value}).catch((error: unknown) =>
						ToastCommands.error(describeSocialError(i18n, error)),
					);
				},
			})),
		});
	}
	main.push({
		icon: <CopyLinkIcon size={20} data-flx="soverix-social.social-post-menu.post-groups.copy-link-icon" />,
		label: i18n._(S.menuCopyLink),
		onClick: () => {
			onClose();
			void TextCopyCommands.copy(i18n, socialPostUrl(post.id));
		},
	});
	if (post.poll?.can_close) {
		const pollId = post.poll.id;
		main.push({
			icon: (
				<LockSimpleIcon size={remFromPx(20)} data-flx="soverix-social.social-post-menu.post-groups.lock-simple-icon" />
			),
			label: i18n._(S.menuClosePoll),
			onClick: () =>
				afterClose(onClose, () =>
					confirmDanger({
						title: i18n._(S.closePollTitle),
						body: i18n._(S.closePollBody),
						confirm: i18n._(S.menuClosePoll),
						onConfirm: async () => {
							try {
								await SocialFeed.closePoll(post.id, pollId);
							} catch (error) {
								ToastCommands.error(describeSocialError(i18n, error));
							}
						},
					}),
				),
		});
	}

	const danger: MenuGroupType['items'] = [];
	if (post.can_delete) {
		danger.push({
			icon: <DeleteIcon size={20} data-flx="soverix-social.social-post-menu.post-groups.delete-icon" />,
			label: i18n._(S.delete),
			danger: true,
			onClick: () =>
				afterClose(onClose, () =>
					confirmDanger({
						title: i18n._(S.deletePostTitle),
						body: i18n._(S.deletePostBody),
						confirm: i18n._(S.delete),
						onConfirm: async () => {
							try {
								await SocialFeed.deletePost(post.id);
							} catch (error) {
								ToastCommands.error(describeSocialError(i18n, error));
							}
						},
					}),
				),
		});
	} else if (!own) {
		danger.push(reportItem(i18n, 'post', post.id, onClose));
		danger.push(blockItem(i18n, post.author_id, onClose));
	}
	const groups: Array<MenuGroupType> = [{items: main}];
	if (danger.length > 0) groups.push({items: danger});
	if (!own) {
		const moderation = moderatorItems(i18n, {type: 'post', post}, post.author_id, onClose);
		if (moderation.length > 0) groups.push({items: moderation});
	}
	return groups;
}

function commentGroups(
	i18n: I18n,
	post: SocialPost,
	comment: SocialComment,
	currentUserId: string | null,
	onClose: () => void,
): Array<MenuGroupType> {
	const items: MenuGroupType['items'] = [];
	if (comment.can_delete) {
		items.push({
			icon: <DeleteIcon size={20} data-flx="soverix-social.social-post-menu.comment-groups.delete-icon" />,
			label: i18n._(S.delete),
			danger: true,
			onClick: () =>
				afterClose(onClose, () =>
					confirmDanger({
						title: i18n._(S.deleteCommentTitle),
						body: i18n._(S.deleteCommentBody),
						confirm: i18n._(S.delete),
						onConfirm: async () => {
							try {
								await SocialFeed.deleteComment(post.id, comment.id);
							} catch (error) {
								ToastCommands.error(describeSocialError(i18n, error));
							}
						},
					}),
				),
		});
	}
	const groups: Array<MenuGroupType> = [];
	if (comment.author_id !== null && comment.author_id !== currentUserId) {
		items.push(reportItem(i18n, 'comment', comment.id, onClose));
		items.push(blockItem(i18n, comment.author_id, onClose));
		const moderation = moderatorItems(i18n, {type: 'comment', post, comment}, comment.author_id, onClose).filter(
			// The post author can already delete it normally.
			(item) => !(comment.can_delete && 'danger' in item && item.danger),
		);
		if (items.length > 0) groups.push({items});
		if (moderation.length > 0) groups.push({items: moderation});
		return groups;
	}
	return items.length > 0 ? [{items}] : [];
}

const MenuContent = observer(({build, onClose}: {build: BuildGroups; onClose: () => void}) => {
	const {i18n} = useLingui();
	return <DataMenuRenderer groups={build(i18n, onClose)} data-flx="soverix-social.menu-content.data-menu-renderer" />;
});

const MenuSheet = observer(({build, onClose}: {build: BuildGroups; onClose: () => void}) => {
	const {i18n} = useLingui();
	return (
		<MenuBottomSheet
			isOpen={true}
			onClose={onClose}
			groups={build(i18n, onClose)}
			data-flx="soverix-social.menu-sheet.menu-bottom-sheet"
		/>
	);
});

/** The ⋯ button: a Fluxer context menu on desktop and web, a bottom sheet on mobile. */
const SocialMenuButton = observer(({build, small}: {build: BuildGroups; small?: boolean}) => {
	const {i18n} = useLingui();
	const {isOpen, withTracking} = useContextMenuTrigger();
	const [sheetOpen, setSheetOpen] = useState(false);
	const open = useCallback(
		(event: React.MouseEvent<HTMLButtonElement>) => {
			event.preventDefault();
			event.stopPropagation();
			if (MobileLayout.enabled) {
				setSheetOpen(true);
				return;
			}
			ContextMenuCommands.openFromElementBottomRight(
				event,
				({onClose}) => (
					<MenuContent build={build} onClose={onClose} data-flx="soverix-social.social-menu-button.menu-content" />
				),
				withTracking(),
			);
		},
		[build, withTracking],
	);
	return (
		<>
			<button
				type="button"
				className={clsx(styles.menuButton, small && styles.menuButtonSmall, isOpen && styles.menuButtonOpen)}
				onClick={open}
				aria-haspopup="menu"
				aria-expanded={isOpen || sheetOpen}
				aria-label={i18n._(S.moreOptions)}
				title={i18n._(S.moreOptions)}
				data-flx="soverix-social.social-menu-button.menu-button"
			>
				<DotsThreeIcon size={20} weight="bold" data-flx="soverix-social.social-menu-button.dots-three-icon" />
			</button>
			{sheetOpen && (
				<MenuSheet
					build={build}
					onClose={() => setSheetOpen(false)}
					data-flx="soverix-social.social-menu-button.menu-sheet"
				/>
			)}
		</>
	);
});

export const SocialPostMenuButton = observer(({post, onEdit}: {post: SocialPost; onEdit: () => void}) => {
	const build = useCallback<BuildGroups>((i18n, onClose) => postGroups(i18n, post, onEdit, onClose), [post, onEdit]);
	return <SocialMenuButton build={build} data-flx="soverix-social.social-post-menu-button.social-menu-button" />;
});

/** Shown only when there is something to do (delete: comment or post author; block: someone else's comment). */
export const SocialCommentMenuButton = observer(({post, comment}: {post: SocialPost; comment: SocialComment}) => {
	const {i18n} = useLingui();
	const currentUserId = Users.currentUserId;
	const build = useCallback<BuildGroups>(
		(lingui, onClose) => commentGroups(lingui, post, comment, currentUserId, onClose),
		[post, comment, currentUserId],
	);
	if (build(i18n, () => undefined).length === 0) return null;
	return (
		<SocialMenuButton small build={build} data-flx="soverix-social.social-comment-menu-button.social-menu-button" />
	);
});
