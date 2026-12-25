// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SettingsTabContainer,
	SettingsTabContent,
	SettingsTabSection,
} from '@app/features/app/components/dialogs/shared/SettingsTabLayout';
import {SocialApi, type SocialUserPermissions} from '@app/features/soverix_social/api/SocialApi';
import {EmptyState, ErrorLine, Loading, Tag} from '@app/features/soverix_social/components/admin/AdminShared';
import styles from '@app/features/soverix_social/components/admin/SocialAdmin.module.css';
import {openModUserModal} from '@app/features/soverix_social/components/SocialModals';
import {formatAbsolute, SocialAvatar} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialUsers} from '@app/features/soverix_social/state/SocialUsers';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Input} from '@app/features/ui/components/form/FormInput';
import Users from '@app/features/user/state/Users';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import {useLingui} from '@lingui/react/macro';
import {
	CrownSimpleIcon,
	GlobeHemisphereWestIcon,
	MagnifyingGlassIcon,
	ProhibitIcon,
	ShieldCheckIcon,
	UsersThreeIcon,
} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import {useCallback, useEffect, useState} from 'react';

const SNOWFLAKE = /^\d{15,20}$/;
const MAX_KNOWN_MATCHES = 20;

const UserRow = observer(
	({userId, permissions, onOpen}: {userId: string; permissions?: SocialUserPermissions; onOpen: () => void}) => {
		const {i18n} = useLingui();
		const user = Users.getUser(userId);
		const ban = permissions?.posting_ban ?? null;
		return (
			<button type="button" className={styles.userRow} onClick={onOpen} data-flx="soverix-social.admin.user-row">
				<SocialAvatar userId={userId} size={32} data-flx="soverix-social.admin.user-row.avatar" />
				<span className={styles.userText} data-flx="soverix-social.admin.user-row.text">
					<span className={styles.userName} data-flx="soverix-social.admin.user-row.name">
						{user ? NicknameUtils.getDisplayName(user) : i18n._(S.unknownUser)}
					</span>
					<span className={styles.muted} data-flx="soverix-social.admin.user-row.id">
						{userId}
					</span>
				</span>
				{permissions?.role === 'owner' && (
					<Tag tone="brand" icon={CrownSimpleIcon} data-flx="soverix-social.admin.user-row.owner">
						{i18n._(S.roleOwner)}
					</Tag>
				)}
				{permissions?.role === 'admin' && (
					<Tag icon={ShieldCheckIcon} data-flx="soverix-social.admin.user-row.admin">
						{i18n._(S.roleAdmin)}
					</Tag>
				)}
				{permissions?.can_post_public && (
					<Tag tone="brand" icon={GlobeHemisphereWestIcon} data-flx="soverix-social.admin.user-row.public">
						{i18n._(S.adminBadgePublic)}
					</Tag>
				)}
				{ban && (
					<Tag tone="danger" icon={ProhibitIcon} data-flx="soverix-social.admin.user-row.ban">
						{ban.until === null
							? i18n._(S.adminBadgeBannedForever)
							: i18n._(S.adminBadgeBannedUntil, {date: formatAbsolute(i18n.locale, ban.until)})}
					</Tag>
				)}
			</button>
		);
	},
);

/**
 * Users with a grant or a ban, and a search. Social stores no names, so a name matches the listed
 * users and those the client already knows (friends, people seen in Social); an ID opens anyone.
 */
export const UsersView = observer(() => {
	const {i18n} = useLingui();
	const [list, setList] = useState<ReadonlyArray<SocialUserPermissions> | null>(null);
	const [error, setError] = useState<unknown>(null);
	const [query, setQuery] = useState('');

	const reload = useCallback(() => {
		SocialApi.mod
			.users()
			.then((result) => {
				SocialUsers.ensure(result.users.map((entry) => entry.user_id));
				setList(result.users);
				setError(null);
			})
			.catch(setError);
	}, []);
	useEffect(reload, [reload]);

	const open = (userId: string) => openModUserModal(userId, reload);
	const needle = query.trim().toLocaleLowerCase();
	const byId = new Map((list ?? []).map((entry) => [entry.user_id, entry]));
	const nameOf = (userId: string) => {
		const user = Users.getUser(userId);
		return user ? `${NicknameUtils.getDisplayName(user)} ${user.username}`.toLocaleLowerCase() : '';
	};

	const listed = (list ?? []).filter(
		(entry) => needle.length === 0 || entry.user_id.includes(needle) || nameOf(entry.user_id).includes(needle),
	);
	const known =
		needle.length < 2 || SNOWFLAKE.test(needle)
			? []
			: Users.getUsers()
					.filter((user) => !user.bot && !byId.has(user.id))
					.filter((user) =>
						`${NicknameUtils.getDisplayName(user)} ${user.username}`.toLocaleLowerCase().includes(needle),
					)
					.slice(0, MAX_KNOWN_MATCHES)
					.map((user) => user.id);
	const exactId = SNOWFLAKE.test(needle) && !byId.has(needle) ? needle : null;

	return (
		<SettingsTabContainer data-flx="soverix-social.admin.users-view.container">
			<SettingsTabContent data-flx="soverix-social.admin.users-view.content">
				<p className={styles.intro} data-flx="soverix-social.admin.users-view.intro">
					{i18n._(S.adminUsersDescription)}
				</p>
				<SettingsTabSection data-flx="soverix-social.admin.users-view.section">
					<Input
						type="search"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						placeholder={i18n._(S.adminUsersSearch)}
						aria-label={i18n._(S.adminUsersSearch)}
						leftIcon={
							<MagnifyingGlassIcon size={remFromPx(16)} data-flx="soverix-social.admin.users-view.search-icon" />
						}
						data-flx="soverix-social.admin.users-view.search"
					/>
					{error !== null && <ErrorLine error={error} data-flx="soverix-social.admin.users-view.error" />}
					{list === null && error === null && <Loading data-flx="soverix-social.admin.users-view.loading" />}
					<div className={styles.stack} data-flx="soverix-social.admin.users-view.list">
						{exactId && (
							<UserRow
								userId={exactId}
								onOpen={() => open(exactId)}
								data-flx="soverix-social.admin.users-view.exact-id"
							/>
						)}
						{listed.map((entry) => (
							<UserRow
								key={entry.user_id}
								userId={entry.user_id}
								permissions={entry}
								onOpen={() => open(entry.user_id)}
								data-flx="soverix-social.admin.users-view.listed"
							/>
						))}
						{known.map((userId) => (
							<UserRow
								key={userId}
								userId={userId}
								onOpen={() => open(userId)}
								data-flx="soverix-social.admin.users-view.known"
							/>
						))}
					</div>
					{list !== null && needle.length === 0 && list.length === 0 && (
						<EmptyState
							icon={UsersThreeIcon}
							title={i18n._(S.adminUsersEmpty)}
							data-flx="soverix-social.admin.users-view.empty"
						/>
					)}
					{list !== null && needle.length > 0 && !exactId && listed.length === 0 && known.length === 0 && (
						<EmptyState
							icon={MagnifyingGlassIcon}
							title={i18n._(S.adminUsersNoMatch)}
							data-flx="soverix-social.admin.users-view.no-match"
						/>
					)}
				</SettingsTabSection>
			</SettingsTabContent>
		</SettingsTabContainer>
	);
});
