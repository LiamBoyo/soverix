// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SettingsTabContainer,
	SettingsTabContent,
	SettingsTabSection,
} from '@app/features/app/components/dialogs/shared/SettingsTabLayout';
import {SocialApi, type SocialBanDuration, type SocialModAction} from '@app/features/soverix_social/api/SocialApi';
import {
	EmptyState,
	PagedState,
	TimeAgo,
	UserChip,
	usePaged,
} from '@app/features/soverix_social/components/admin/AdminShared';
import {CONTENT_SETTINGS, LIMIT_SETTINGS} from '@app/features/soverix_social/components/admin/SettingsView';
import styles from '@app/features/soverix_social/components/admin/SocialAdmin.module.css';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialUsers} from '@app/features/soverix_social/state/SocialUsers';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import Users from '@app/features/user/state/Users';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import type {I18n, MessageDescriptor} from '@lingui/core';
import {useLingui} from '@lingui/react/macro';
import {
	CheckCircleIcon,
	ClockCounterClockwiseIcon,
	FlagIcon,
	GlobeHemisphereWestIcon,
	type Icon,
	ProhibitIcon,
	SlidersHorizontalIcon,
	TrashIcon,
} from '@phosphor-icons/react';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import {useCallback, useEffect, useState} from 'react';

type Category = '' | 'deletes' | 'bans' | 'unbans' | 'public' | 'settings' | 'reports';

const CATEGORIES: ReadonlyArray<{value: Category; label: MessageDescriptor; actions: ReadonlyArray<string>}> = [
	{value: '', label: S.adminLogAllActions, actions: []},
	{value: 'deletes', label: S.logDeletes, actions: ['delete_post', 'delete_comment']},
	{value: 'bans', label: S.logBans, actions: ['ban', 'ban_denied']},
	{value: 'unbans', label: S.logUnbans, actions: ['unban']},
	{value: 'public', label: S.logPublic, actions: ['grant_public', 'revoke_public']},
	{value: 'settings', label: S.logSettings, actions: ['update_settings']},
	{value: 'reports', label: S.logReports, actions: ['resolve_report', 'dismiss_report']},
];

const ACTION_LABELS: Readonly<Record<string, MessageDescriptor>> = {
	delete_post: S.actionDeletePost,
	delete_comment: S.actionDeleteComment,
	grant_public: S.actionGrantPublic,
	revoke_public: S.actionRevokePublic,
	ban: S.actionBan,
	unban: S.actionUnban,
	update_settings: S.actionUpdateSettings,
	resolve_report: S.actionResolveReport,
	dismiss_report: S.actionDismissReport,
	ban_denied: S.actionBanDenied,
};

const ACTION_ICON: Readonly<Record<string, {icon: Icon; tone?: string}>> = {
	delete_post: {icon: TrashIcon, tone: styles.logIconDanger},
	delete_comment: {icon: TrashIcon, tone: styles.logIconDanger},
	ban: {icon: ProhibitIcon, tone: styles.logIconDanger},
	unban: {icon: CheckCircleIcon, tone: styles.logIconPositive},
	grant_public: {icon: GlobeHemisphereWestIcon, tone: styles.logIconBrand},
	revoke_public: {icon: GlobeHemisphereWestIcon},
	update_settings: {icon: SlidersHorizontalIcon},
	resolve_report: {icon: FlagIcon, tone: styles.logIconPositive},
	dismiss_report: {icon: FlagIcon},
	ban_denied: {icon: ProhibitIcon},
};

const BAN_LABELS: Readonly<Record<SocialBanDuration, MessageDescriptor>> = {
	'1d': S.pollDuration1d,
	'7d': S.pollDuration7d,
	'30d': S.modBan30d,
	permanent: S.modBanPermanent,
};

const SETTING_META = {...CONTENT_SETTINGS, ...LIMIT_SETTINGS};

/** The change of an entry as "old → new" (settings, Everyone right) or the ban length. */
function describeChange(i18n: I18n, action: SocialModAction): string | null {
	switch (action.action) {
		case 'grant_public':
			return i18n._(S.logChangePublicOn);
		case 'revoke_public': {
			const demoted = action.details?.demoted_posts;
			const off = i18n._(S.logChangePublicOff);
			return typeof demoted === 'number' && demoted > 0
				? `${off} · ${i18n._(S.logChangeDemoted, {count: demoted})}`
				: off;
		}
		case 'ban_denied': {
			const code = action.details?.code;
			if (code === 'CANNOT_BAN_OWNER') return i18n._(S.errorCannotBanOwner);
			if (code === 'ADMIN_BAN_REQUIRES_OWNER') return i18n._(S.errorAdminBanRequiresOwner);
			return null;
		}
		case 'ban': {
			const duration = action.details?.duration as SocialBanDuration | undefined;
			return duration && BAN_LABELS[duration] ? i18n._(S.logChangeBan, {duration: i18n._(BAN_LABELS[duration])}) : null;
		}
		case 'update_settings':
			return Object.entries(action.details ?? {})
				.map(([key, change]) => {
					const meta = SETTING_META[key];
					const setting = meta ? i18n._(meta.label) : key;
					return Array.isArray(change)
						? i18n._(S.logChangeSetting, {setting, from: String(change[0]), to: String(change[1])})
						: setting;
				})
				.join(' · ');
		default:
			return null;
	}
}

const LogRow = observer(({action}: {action: SocialModAction}) => {
	const {i18n} = useLingui();
	const look = ACTION_ICON[action.action] ?? {icon: ClockCounterClockwiseIcon};
	const label = ACTION_LABELS[action.action];
	const change = describeChange(i18n, action);
	const details = [change, action.reason ? i18n._(S.logReason, {reason: action.reason}) : null].filter(Boolean);
	return (
		<li className={styles.logRow} data-flx="soverix-social.admin.log-row">
			<span className={clsx(styles.logIcon, look.tone)} aria-hidden="true" data-flx="soverix-social.admin.log-row.icon">
				<look.icon size={remFromPx(14)} weight="bold" data-flx="soverix-social.admin.log-row.icon-svg" />
			</span>
			<div className={styles.logText} data-flx="soverix-social.admin.log-row.text">
				<UserChip userId={action.actor_user_id} data-flx="soverix-social.admin.log-row.actor" />
				<span data-flx="soverix-social.admin.log-row.action">{label ? i18n._(label) : action.action}</span>
				{action.target_type === 'user' && action.target_id && (
					<UserChip userId={action.target_id} data-flx="soverix-social.admin.log-row.target-user" />
				)}
				{action.target_type === 'post' && action.target_id && (
					<span className={styles.muted} data-flx="soverix-social.admin.log-row.target-post">
						{i18n._(S.logTargetPost, {id: action.target_id})}
					</span>
				)}
				{action.target_type === 'comment' && action.target_id && (
					<span className={styles.muted} data-flx="soverix-social.admin.log-row.target-comment">
						{i18n._(S.logTargetComment, {id: action.target_id})}
					</span>
				)}
				{details.length > 0 && (
					<span className={styles.logDetails} data-flx="soverix-social.admin.log-row.details">
						{details.join(' · ')}
					</span>
				)}
			</div>
			<TimeAgo iso={action.created_at} className={styles.logTime} data-flx="soverix-social.admin.log-row.time" />
		</li>
	);
});

export const LogView = observer(() => {
	const {i18n} = useLingui();
	const [category, setCategory] = useState<Category>('');
	const [actorId, setActorId] = useState('');
	const [actors, setActors] = useState<ReadonlyArray<string>>([]);

	useEffect(() => {
		SocialApi.mod
			.actors()
			.then((result) => {
				SocialUsers.ensure(result.actors);
				setActors(result.actors);
			})
			.catch(() => undefined);
	}, []);

	const load = useCallback(
		async (before: string | null) => {
			const actions = CATEGORIES.find((entry) => entry.value === category)?.actions ?? [];
			const page = await SocialApi.mod.actions(before, {actions, actorId: actorId || null});
			SocialUsers.ensure(
				page.actions.flatMap((entry) => [entry.actor_user_id, entry.target_type === 'user' ? entry.target_id : null]),
			);
			return {items: page.actions, next: page.next_before};
		},
		[category, actorId],
	);
	const paged = usePaged(load);

	const actorOptions = [
		{value: '', label: i18n._(S.adminLogAllActors)},
		...actors.map((id) => {
			const user = Users.getUser(id);
			return {value: id, label: user ? NicknameUtils.getDisplayName(user) : id};
		}),
	];

	return (
		<SettingsTabContainer data-flx="soverix-social.admin.log-view.container">
			<SettingsTabContent data-flx="soverix-social.admin.log-view.content">
				<p className={styles.intro} data-flx="soverix-social.admin.log-view.intro">
					{i18n._(S.adminLogDescription)}
				</p>
				<SettingsTabSection data-flx="soverix-social.admin.log-view.section">
					<div className={styles.filters} data-flx="soverix-social.admin.log-view.filters">
						<Combobox
							label={i18n._(S.adminLogFilterAction)}
							value={category}
							options={CATEGORIES.map((entry) => ({value: entry.value, label: i18n._(entry.label)}))}
							onChange={(value) => setCategory(value as Category)}
							data-flx="soverix-social.admin.log-view.filter-action"
						/>
						<Combobox
							label={i18n._(S.adminLogFilterActor)}
							value={actorId}
							options={actorOptions}
							onChange={setActorId}
							isSearchable
							data-flx="soverix-social.admin.log-view.filter-actor"
						/>
					</div>
					{paged.items !== null && paged.items.length > 0 && (
						<ul className={styles.timeline} data-flx="soverix-social.admin.log-view.timeline">
							{paged.items.map((action) => (
								<LogRow key={action.id} action={action} data-flx="soverix-social.admin.log-view.log-row" />
							))}
						</ul>
					)}
					{paged.items?.length === 0 && (
						<EmptyState
							icon={ClockCounterClockwiseIcon}
							title={i18n._(S.adminLogEmpty)}
							data-flx="soverix-social.admin.log-view.empty"
						/>
					)}
					<PagedState paged={paged} data-flx="soverix-social.admin.log-view.paged-state" />
				</SettingsTabSection>
			</SettingsTabContent>
		</SettingsTabContainer>
	);
});
