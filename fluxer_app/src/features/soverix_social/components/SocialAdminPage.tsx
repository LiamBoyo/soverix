// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import {SafeMarkdown} from '@app/features/messaging/components/markdown';
import {MarkdownContext} from '@app/features/messaging/components/markdown/renderers/RendererTypes';
import {
	SocialApi,
	type SocialModAction,
	type SocialReport,
	type SocialSetting,
	type SocialUserPermissions,
} from '@app/features/soverix_social/api/SocialApi';
import {SocialMediaGrid} from '@app/features/soverix_social/components/SocialMediaGrid';
import {openModUserModal, REPORT_REASONS} from '@app/features/soverix_social/components/SocialModals';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {
	describeBan,
	describeSocialError,
	formatAbsolute,
	formatRelative,
	openSocialPost,
	SocialAvatar,
	SocialProfileLink,
	SocialUserName,
} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialUsers} from '@app/features/soverix_social/state/SocialUsers';
import markupStyles from '@app/features/theme/styles/Markup.module.css';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Spinner} from '@app/features/ui/components/Spinner';
import type {MessageDescriptor} from '@lingui/core';
import {useLingui} from '@lingui/react/macro';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useState} from 'react';

type AdminTab = 'reports' | 'users' | 'settings' | 'log';

const TABS: ReadonlyArray<{value: AdminTab; label: MessageDescriptor}> = [
	{value: 'reports', label: S.adminTabReports},
	{value: 'users', label: S.adminTabUsers},
	{value: 'settings', label: S.adminTabSettings},
	{value: 'log', label: S.adminTabLog},
];

const STATUSES: ReadonlyArray<{value: SocialReport['status']; label: MessageDescriptor}> = [
	{value: 'open', label: S.adminStatusOpen},
	{value: 'resolved', label: S.adminStatusResolved},
	{value: 'dismissed', label: S.adminStatusDismissed},
];

const SETTING_LABELS: Readonly<Record<string, MessageDescriptor>> = {
	post_max_length: S.settingPostMaxLength,
	comment_max_length: S.settingCommentMaxLength,
	max_media_per_post: S.settingMaxMedia,
	max_revisions_per_post: S.settingMaxRevisions,
	poll_option_max_length: S.settingPollOptionMaxLength,
	rate_posts_per_hour: S.settingRatePosts,
	rate_comments_per_10_minutes: S.settingRateComments,
	rate_likes_per_minute: S.settingRateLikes,
	rate_edits_per_hour: S.settingRateEdits,
	rate_votes_per_hour: S.settingRateVotes,
	rate_reports_per_hour: S.settingRateReports,
};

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
};

function Chips<T extends string>({
	value,
	options,
	onChange,
	label,
}: {
	value: T;
	options: ReadonlyArray<{value: T; label: MessageDescriptor}>;
	onChange: (value: T) => void;
	label: string;
}) {
	const {i18n} = useLingui();
	return (
		<div className={styles.tabs} role="tablist" aria-label={label} data-flx="soverix-social.admin.chips">
			{options.map((option) => (
				<button
					key={option.value}
					type="button"
					role="tab"
					aria-selected={value === option.value}
					className={clsx(styles.tab, value === option.value && styles.tabActive)}
					onClick={() => onChange(option.value)}
					data-flx="soverix-social.admin.chips.tab"
				>
					{i18n._(option.label)}
				</button>
			))}
		</div>
	);
}

function UserLine({userId}: {userId: string}) {
	return (
		<SocialProfileLink userId={userId} data-flx="soverix-social.admin.user-line.profile-link">
			<SocialAvatar userId={userId} size={20} data-flx="soverix-social.admin.user-line.social-avatar" />
			<SocialUserName userId={userId} data-flx="soverix-social.admin.user-line.social-user-name" />
		</SocialProfileLink>
	);
}

function confirm(title: string, body: string, confirmText: string, onConfirm: () => Promise<void>): void {
	ModalCommands.push(
		modal(() => (
			<ConfirmModal
				title={title}
				description={body}
				primaryText={confirmText}
				primaryVariant="danger"
				onPrimary={onConfirm}
				data-flx="soverix-social.admin.confirm.confirm-modal"
			/>
		)),
	);
}

/** Loads pages of a list keyed by a `before` cursor. */
function usePaged<T>(load: (before: string | null) => Promise<{items: ReadonlyArray<T>; next: string | null}>) {
	const [items, setItems] = useState<ReadonlyArray<T> | null>(null);
	const [next, setNext] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<unknown>(null);
	const fetchPage = useCallback(
		async (before: string | null) => {
			setLoading(true);
			setError(null);
			try {
				const page = await load(before);
				setItems((current) => (before === null ? page.items : [...(current ?? []), ...page.items]));
				setNext(page.next);
			} catch (reason) {
				setError(reason);
			} finally {
				setLoading(false);
			}
		},
		[load],
	);
	useEffect(() => {
		setItems(null);
		void fetchPage(null);
	}, [fetchPage]);
	return {items, next, loading, error, reload: () => fetchPage(null), more: () => next && fetchPage(next)};
}

const PagedFooter = ({paged}: {paged: {next: string | null; loading: boolean; more: () => unknown}}) => {
	const {i18n} = useLingui();
	if (paged.next === null) return null;
	return (
		<div className={styles.centered} data-flx="soverix-social.admin.paged-footer">
			<Button
				small
				fitContent
				variant="secondary"
				submitting={paged.loading}
				onClick={() => void paged.more()}
				data-flx="soverix-social.admin.paged-footer.button.more"
			>
				{i18n._(S.feedLoadMore)}
			</Button>
		</div>
	);
};

const ListState = ({loading, error, empty}: {loading: boolean; error: unknown; empty: boolean}) => {
	const {i18n} = useLingui();
	if (error !== null) {
		return (
			<span className={styles.muted} data-flx="soverix-social.admin.list-state.error">
				{describeSocialError(i18n, error)}
			</span>
		);
	}
	if (loading && empty) {
		return (
			<div className={styles.centered} data-flx="soverix-social.admin.list-state.loading">
				<Spinner data-flx="soverix-social.admin.list-state.spinner" />
			</div>
		);
	}
	return null;
};

const ReportCard = observer(({report, onChanged}: {report: SocialReport; onChanged: () => void}) => {
	const {i18n} = useLingui();
	const [busy, setBusy] = useState(false);
	const reason = REPORT_REASONS.find((entry) => entry.value === report.reason);
	const run = async (action: () => Promise<unknown>) => {
		setBusy(true);
		try {
			await action();
			onChanged();
		} catch (error) {
			ToastCommands.error(describeSocialError(i18n, error));
		} finally {
			setBusy(false);
		}
	};
	const deleteContent = () =>
		confirm(
			i18n._(report.target_type === 'post' ? S.deletePostTitle : S.deleteCommentTitle),
			i18n._(report.target_type === 'post' ? S.modDeletePostBody : S.modDeleteCommentBody),
			i18n._(S.delete),
			() =>
				run(() =>
					report.target_type === 'post'
						? SocialApi.mod.deletePost(report.target_id, report.note)
						: SocialApi.mod.deleteComment(report.target_id, report.note),
				),
		);

	return (
		<article className={styles.card} data-flx="soverix-social.admin.report-card">
			<header className={styles.adminRow} data-flx="soverix-social.admin.report-card.header">
				<span className={styles.userName} data-flx="soverix-social.admin.report-card.reason">
					{reason ? i18n._(reason.label) : report.reason} ·{' '}
					{i18n._(report.target_type === 'post' ? S.singlePostTitle : S.adminTargetComment)}
				</span>
				<time
					className={styles.muted}
					dateTime={report.created_at}
					title={formatAbsolute(i18n.locale, report.created_at)}
					data-flx="soverix-social.admin.report-card.time"
				>
					{formatRelative(i18n.locale, report.created_at)}
				</time>
				{report.status === 'open' && report.open_reports > 1 && (
					<span className={styles.badge} data-flx="soverix-social.admin.report-card.count">
						{i18n._(S.adminOpenReports, {count: report.open_reports})}
					</span>
				)}
			</header>
			{report.note && (
				<p className={styles.adminNote} data-flx="soverix-social.admin.report-card.note">
					{report.note}
				</p>
			)}
			<div className={styles.adminRow} data-flx="soverix-social.admin.report-card.people">
				<span className={styles.muted} data-flx="soverix-social.admin.report-card.reporter-label">
					{i18n._(S.adminReportedBy)}
				</span>
				<UserLine userId={report.reporter_id} data-flx="soverix-social.admin.report-card.reporter" />
				<span className={styles.muted} data-flx="soverix-social.admin.report-card.author-label">
					{i18n._(S.adminAuthor)}
				</span>
				<UserLine userId={report.target_author_id} data-flx="soverix-social.admin.report-card.author" />
			</div>
			<div className={styles.adminContent} data-flx="soverix-social.admin.report-card.content">
				{report.target.deleted ? (
					<span className={styles.muted} data-flx="soverix-social.admin.report-card.deleted">
						{i18n._(S.adminContentDeleted)}
					</span>
				) : (
					<>
						{report.target.body && (
							<div className={markupStyles.markup} data-flx="soverix-social.admin.report-card.body">
								<SafeMarkdown
									content={report.target.body}
									options={{context: MarkdownContext.STANDARD_WITHOUT_JUMBO}}
									data-flx="soverix-social.admin.report-card.safe-markdown"
								/>
							</div>
						)}
						<SocialMediaGrid media={report.target.media} data-flx="soverix-social.admin.report-card.media" />
					</>
				)}
			</div>
			{report.status === 'open' ? (
				<div className={styles.adminActions} data-flx="soverix-social.admin.report-card.actions">
					<Button
						small
						fitContent
						variant="secondary"
						onClick={() => openSocialPost(report.post_id)}
						data-flx="soverix-social.admin.report-card.button.open-post"
					>
						{i18n._(S.adminOpenPost)}
					</Button>
					<Button
						small
						fitContent
						variant="secondary"
						onClick={() => openModUserModal(report.target_author_id)}
						data-flx="soverix-social.admin.report-card.button.moderate"
					>
						{i18n._(S.menuModerateUser)}
					</Button>
					{!report.target.deleted && (
						<Button
							small
							fitContent
							variant="danger"
							disabled={busy}
							onClick={deleteContent}
							data-flx="soverix-social.admin.report-card.button.delete"
						>
							{i18n._(S.adminDeleteContent)}
						</Button>
					)}
					<Button
						small
						fitContent
						variant="secondary"
						submitting={busy}
						onClick={() => void run(() => SocialApi.mod.handleReport(report.id, 'dismissed'))}
						data-flx="soverix-social.admin.report-card.button.dismiss"
					>
						{i18n._(S.adminDismiss)}
					</Button>
					<Button
						small
						fitContent
						submitting={busy}
						onClick={() => void run(() => SocialApi.mod.handleReport(report.id, 'resolved'))}
						data-flx="soverix-social.admin.report-card.button.resolve"
					>
						{i18n._(S.adminResolve)}
					</Button>
				</div>
			) : (
				<div className={styles.adminRow} data-flx="soverix-social.admin.report-card.handled">
					<span className={styles.muted} data-flx="soverix-social.admin.report-card.status">
						{i18n._(report.status === 'resolved' ? S.adminStatusResolved : S.adminStatusDismissed)}
						{report.handled_at ? ` · ${formatAbsolute(i18n.locale, report.handled_at)}` : ''}
						{report.resolution ? ` · ${report.resolution}` : ''}
					</span>
					{report.handled_by && (
						<UserLine userId={report.handled_by} data-flx="soverix-social.admin.report-card.handled-by" />
					)}
				</div>
			)}
		</article>
	);
});

const ReportsTab = observer(() => {
	const {i18n} = useLingui();
	const [status, setStatus] = useState<SocialReport['status']>('open');
	const load = useCallback(
		async (before: string | null) => {
			const page = await SocialApi.mod.reports(status, before);
			SocialUsers.ensure(
				page.reports.flatMap((report) => [report.reporter_id, report.target_author_id, report.handled_by]),
			);
			return {items: page.reports, next: page.next_before};
		},
		[status],
	);
	const paged = usePaged(load);
	return (
		<>
			<Chips
				value={status}
				options={STATUSES}
				onChange={setStatus}
				label={i18n._(S.adminTabReports)}
				data-flx="soverix-social.admin.reports-tab.chips"
			/>
			<ListState
				loading={paged.loading}
				error={paged.error}
				empty={paged.items === null}
				data-flx="soverix-social.admin.reports-tab.list-state"
			/>
			{paged.items?.map((report) => (
				<ReportCard
					key={report.id}
					report={report}
					onChanged={() => void paged.reload()}
					data-flx="soverix-social.admin.reports-tab.report-card"
				/>
			))}
			{paged.items?.length === 0 && (
				<span className={styles.muted} data-flx="soverix-social.admin.reports-tab.empty">
					{i18n._(S.adminNoReports)}
				</span>
			)}
			<PagedFooter paged={paged} data-flx="soverix-social.admin.reports-tab.paged-footer" />
		</>
	);
});

const UsersTab = observer(() => {
	const {i18n} = useLingui();
	const [users, setUsers] = useState<ReadonlyArray<SocialUserPermissions> | null>(null);
	const [error, setError] = useState<unknown>(null);
	const [userId, setUserId] = useState('');
	const reload = useCallback(() => {
		SocialApi.mod
			.users()
			.then((result) => {
				SocialUsers.ensure(result.users.map((entry) => entry.user_id));
				setUsers(result.users);
				setError(null);
			})
			.catch(setError);
	}, []);
	useEffect(reload, [reload]);
	const validId = /^\d{1,20}$/.test(userId.trim());
	return (
		<>
			<form
				className={styles.adminRow}
				onSubmit={(event) => {
					event.preventDefault();
					if (validId) openModUserModal(userId.trim(), reload);
				}}
				data-flx="soverix-social.admin.users-tab.form"
			>
				<input
					type="text"
					inputMode="numeric"
					className={styles.input}
					value={userId}
					onChange={(event) => setUserId(event.target.value)}
					placeholder={i18n._(S.adminUserIdPlaceholder)}
					aria-label={i18n._(S.adminUserIdPlaceholder)}
					data-flx="soverix-social.admin.users-tab.input.user-id"
				/>
				<Button
					small
					fitContent
					type="submit"
					disabled={!validId}
					data-flx="soverix-social.admin.users-tab.button.open"
				>
					{i18n._(S.adminUserOpen)}
				</Button>
			</form>
			<ListState
				loading={users === null}
				error={error}
				empty={users === null}
				data-flx="soverix-social.admin.users-tab.list-state"
			/>
			{users?.length === 0 && (
				<span className={styles.muted} data-flx="soverix-social.admin.users-tab.empty">
					{i18n._(S.adminUsersEmpty)}
				</span>
			)}
			{users?.map((entry) => (
				<div
					key={entry.user_id}
					className={clsx(styles.card, styles.adminRow)}
					data-flx="soverix-social.admin.users-tab.row"
				>
					<UserLine userId={entry.user_id} data-flx="soverix-social.admin.users-tab.user-line" />
					<span className={styles.muted} data-flx="soverix-social.admin.users-tab.user-id">
						{entry.user_id}
					</span>
					{entry.can_post_public && (
						<span className={styles.badge} data-flx="soverix-social.admin.users-tab.public">
							{i18n._(S.modCanPostPublic)}
						</span>
					)}
					{entry.posting_ban && (
						<span className={styles.counterOver} data-flx="soverix-social.admin.users-tab.ban">
							{describeBan(i18n, entry.posting_ban, true)}
						</span>
					)}
					<Button
						small
						fitContent
						variant="secondary"
						onClick={() => openModUserModal(entry.user_id, reload)}
						data-flx="soverix-social.admin.users-tab.button.moderate"
					>
						{i18n._(S.menuModerateUser)}
					</Button>
				</div>
			))}
		</>
	);
});

const SettingRow = ({
	setting,
	onSaved,
}: {
	setting: SocialSetting;
	onSaved: (list: ReadonlyArray<SocialSetting>) => void;
}) => {
	const {i18n} = useLingui();
	const [value, setValue] = useState(String(setting.value));
	const [busy, setBusy] = useState(false);
	useEffect(() => setValue(String(setting.value)), [setting.value]);
	const parsed = Number(value);
	const valid = Number.isInteger(parsed) && parsed >= setting.min && parsed <= setting.max;
	const save = async (next: number | null) => {
		setBusy(true);
		try {
			const result = await SocialApi.mod.updateSettings({[setting.key]: next});
			onSaved(result.settings);
			ToastCommands.success(i18n._(S.modSaved));
		} catch (error) {
			ToastCommands.error(describeSocialError(i18n, error));
		} finally {
			setBusy(false);
		}
	};
	const label = SETTING_LABELS[setting.key];
	return (
		<div className={clsx(styles.card, styles.settingRow)} data-flx="soverix-social.admin.setting-row">
			<div className={styles.postMeta} data-flx="soverix-social.admin.setting-row.text">
				<span className={styles.userName} data-flx="soverix-social.admin.setting-row.label">
					{label ? i18n._(label) : setting.key}
				</span>
				<span className={styles.muted} data-flx="soverix-social.admin.setting-row.hint">
					{i18n._(S.adminSettingHint, {value: setting.default, min: setting.min, max: setting.max})}
				</span>
			</div>
			<input
				type="number"
				className={clsx(styles.input, styles.numberInput)}
				min={setting.min}
				max={setting.max}
				value={value}
				onChange={(event) => setValue(event.target.value)}
				aria-label={label ? i18n._(label) : setting.key}
				data-flx="soverix-social.admin.setting-row.input"
			/>
			<Button
				small
				fitContent
				disabled={!valid || parsed === setting.value}
				submitting={busy}
				onClick={() => void save(parsed)}
				data-flx="soverix-social.admin.setting-row.button.save"
			>
				{i18n._(S.save)}
			</Button>
			{setting.overridden && (
				<Button
					small
					fitContent
					variant="secondary"
					disabled={busy}
					onClick={() => void save(null)}
					data-flx="soverix-social.admin.setting-row.button.reset"
				>
					{i18n._(S.adminSettingReset)}
				</Button>
			)}
		</div>
	);
};

const SettingsTab = () => {
	const [settings, setSettings] = useState<ReadonlyArray<SocialSetting> | null>(null);
	const [error, setError] = useState<unknown>(null);
	useEffect(() => {
		SocialApi.mod
			.settings()
			.then((result) => setSettings(result.settings))
			.catch(setError);
	}, []);
	return (
		<>
			<ListState
				loading={settings === null}
				error={error}
				empty={settings === null}
				data-flx="soverix-social.admin.settings-tab.list-state"
			/>
			{settings?.map((setting) => (
				<SettingRow
					key={setting.key}
					setting={setting}
					onSaved={setSettings}
					data-flx="soverix-social.admin.settings-tab.setting-row"
				/>
			))}
		</>
	);
};

function actionDetails(action: SocialModAction): string | null {
	if (action.action !== 'update_settings' || action.details === null) return null;
	return Object.entries(action.details)
		.map(([key, change]) => (Array.isArray(change) ? `${key}: ${change[0]} → ${change[1]}` : key))
		.join(', ');
}

const LogTab = observer(() => {
	const {i18n} = useLingui();
	const load = useCallback(async (before: string | null) => {
		const page = await SocialApi.mod.actions(before);
		SocialUsers.ensure(
			page.actions.flatMap((action) => [action.actor_user_id, action.target_type === 'user' ? action.target_id : null]),
		);
		return {items: page.actions, next: page.next_before};
	}, []);
	const paged = usePaged(load);
	return (
		<>
			<ListState
				loading={paged.loading}
				error={paged.error}
				empty={paged.items === null}
				data-flx="soverix-social.admin.log-tab.list-state"
			/>
			{paged.items?.length === 0 && (
				<span className={styles.muted} data-flx="soverix-social.admin.log-tab.empty">
					{i18n._(S.adminLogEmpty)}
				</span>
			)}
			{paged.items?.map((action) => {
				const label = ACTION_LABELS[action.action];
				const details = actionDetails(action);
				return (
					<div
						key={action.id}
						className={clsx(styles.card, styles.adminRow)}
						data-flx="soverix-social.admin.log-tab.row"
					>
						<UserLine userId={action.actor_user_id} data-flx="soverix-social.admin.log-tab.actor" />
						<span data-flx="soverix-social.admin.log-tab.action">{label ? i18n._(label) : action.action}</span>
						{action.target_type === 'user' && action.target_id && (
							<UserLine userId={action.target_id} data-flx="soverix-social.admin.log-tab.target" />
						)}
						{action.target_type !== 'user' && action.target_id && (
							<span className={styles.muted} data-flx="soverix-social.admin.log-tab.target-id">
								{action.target_type} {action.target_id}
							</span>
						)}
						{(action.reason || details) && (
							<span className={styles.muted} data-flx="soverix-social.admin.log-tab.reason">
								{[action.reason, details].filter(Boolean).join(' · ')}
							</span>
						)}
						<time
							className={styles.muted}
							dateTime={action.created_at}
							title={formatAbsolute(i18n.locale, action.created_at)}
							data-flx="soverix-social.admin.log-tab.time"
						>
							{formatRelative(i18n.locale, action.created_at)}
						</time>
					</div>
				);
			})}
			<PagedFooter paged={paged} data-flx="soverix-social.admin.log-tab.paged-footer" />
		</>
	);
});

/** The Social admin page (`?view=admin`), for Fluxer staff and SOCIAL_ADMIN_USER_IDS. */
export const SocialAdminPage = observer(() => {
	const {i18n} = useLingui();
	const [tab, setTab] = useState<AdminTab>('reports');
	const content: Record<AdminTab, React.ReactNode> = {
		reports: <ReportsTab data-flx="soverix-social.social-admin-page.reports-tab" />,
		users: <UsersTab data-flx="soverix-social.social-admin-page.users-tab" />,
		settings: <SettingsTab data-flx="soverix-social.social-admin-page.settings-tab" />,
		log: <LogTab data-flx="soverix-social.social-admin-page.log-tab" />,
	};
	return (
		<>
			<Chips
				value={tab}
				options={TABS}
				onChange={setTab}
				label={i18n._(S.adminTitle)}
				data-flx="soverix-social.social-admin-page.chips"
			/>
			{content[tab]}
		</>
	);
});
