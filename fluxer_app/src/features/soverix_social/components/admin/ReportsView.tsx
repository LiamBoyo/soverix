// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import {
	SettingsTabContainer,
	SettingsTabContent,
	SettingsTabSection,
} from '@app/features/app/components/dialogs/shared/SettingsTabLayout';
import {resolveSocialUrl, SocialApi, type SocialReport} from '@app/features/soverix_social/api/SocialApi';
import {
	EmptyState,
	PagedState,
	Tag,
	type TagTone,
	TimeAgo,
	UserChip,
	usePaged,
} from '@app/features/soverix_social/components/admin/AdminShared';
import styles from '@app/features/soverix_social/components/admin/SocialAdmin.module.css';
import {openModUserModal, REPORT_REASONS} from '@app/features/soverix_social/components/SocialModals';
import {describeSocialError, openSocialPost} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialFeed} from '@app/features/soverix_social/state/SocialFeed';
import {SocialUsers} from '@app/features/soverix_social/state/SocialUsers';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {SegmentedTabs} from '@app/features/ui/segmented_tabs/SegmentedTabs';
import type {MessageDescriptor} from '@lingui/core';
import {useLingui} from '@lingui/react/macro';
import {
	CheckCircleIcon,
	CheckIcon,
	ConfettiIcon,
	type Icon,
	ProhibitIcon,
	ShieldCheckIcon,
	TrashIcon,
	XCircleIcon,
	XIcon,
} from '@phosphor-icons/react';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import {useCallback, useState} from 'react';

type Status = SocialReport['status'];

const REASON_TONE: Record<SocialReport['reason'], TagTone> = {
	nsfw: 'danger',
	harassment: 'warning',
	spam: 'idle',
	other: 'neutral',
};

const EMPTY: Record<Status, {icon: Icon; title: MessageDescriptor; hint?: MessageDescriptor}> = {
	open: {icon: ConfettiIcon, title: S.adminNoOpenReports, hint: S.adminNoOpenReportsHint},
	resolved: {icon: CheckCircleIcon, title: S.adminNoResolvedReports},
	dismissed: {icon: XCircleIcon, title: S.adminNoDismissedReports},
};

const ReportCard = observer(({report, onChanged}: {report: SocialReport; onChanged: () => void}) => {
	const {i18n} = useLingui();
	const [busy, setBusy] = useState(false);
	const [expanded, setExpanded] = useState(false);
	const reason = REPORT_REASONS.find((entry) => entry.value === report.reason);
	const body = report.target.body ?? '';
	const long = body.length > 280 || body.split('\n').length > 4;

	const run = async (action: () => Promise<unknown>) => {
		setBusy(true);
		try {
			await action();
			onChanged();
			void SocialFeed.loadMe();
		} catch (error) {
			ToastCommands.error(describeSocialError(i18n, error));
		} finally {
			setBusy(false);
		}
	};

	const confirmDelete = () =>
		ModalCommands.push(
			modal(() => (
				<ConfirmModal
					title={i18n._(report.target_type === 'post' ? S.deletePostTitle : S.deleteCommentTitle)}
					description={i18n._(report.target_type === 'post' ? S.modDeletePostBody : S.modDeleteCommentBody)}
					primaryText={i18n._(S.delete)}
					primaryVariant="danger"
					onPrimary={() =>
						run(() =>
							report.target_type === 'post'
								? SocialApi.mod.deletePost(report.target_id, report.note)
								: SocialApi.mod.deleteComment(report.target_id, report.note),
						)
					}
					data-flx="soverix-social.admin.report-card.confirm-delete"
				/>
			)),
		);

	const openPost = () => {
		ModalCommands.pop();
		openSocialPost(report.post_id);
	};

	return (
		<article className={styles.card} data-flx="soverix-social.admin.report-card">
			<header className={styles.cardHeader} data-flx="soverix-social.admin.report-card.header">
				<Tag tone={REASON_TONE[report.reason]} data-flx="soverix-social.admin.report-card.reason">
					{reason ? i18n._(reason.label) : report.reason}
				</Tag>
				<span className={styles.muted} data-flx="soverix-social.admin.report-card.type">
					{i18n._(report.target_type === 'post' ? S.singlePostTitle : S.adminTargetComment)}
				</span>
				{report.status === 'open' && report.open_reports > 1 && (
					<Tag data-flx="soverix-social.admin.report-card.count">
						{i18n._(S.adminOpenReports, {count: report.open_reports})}
					</Tag>
				)}
				<span className={styles.cardHeaderEnd} data-flx="soverix-social.admin.report-card.header-end">
					<button
						type="button"
						className={styles.linkButton}
						onClick={openPost}
						data-flx="soverix-social.admin.report-card.open-post"
					>
						{i18n._(S.adminOpenPost)}
					</button>
					<TimeAgo iso={report.created_at} data-flx="soverix-social.admin.report-card.time" />
				</span>
			</header>
			<div className={styles.row} data-flx="soverix-social.admin.report-card.people">
				<span className={styles.muted} data-flx="soverix-social.admin.report-card.reporter-label">
					{i18n._(S.adminReportedBy)}
				</span>
				<UserChip userId={report.reporter_id} data-flx="soverix-social.admin.report-card.reporter" />
				<span className={styles.muted} data-flx="soverix-social.admin.report-card.author-label">
					{i18n._(S.adminAuthor)}
				</span>
				<UserChip userId={report.target_author_id} data-flx="soverix-social.admin.report-card.author" />
			</div>
			{report.note && (
				<p className={styles.note} data-flx="soverix-social.admin.report-card.note">
					{report.note}
				</p>
			)}
			<div className={styles.preview} data-flx="soverix-social.admin.report-card.preview">
				{report.target.deleted ? (
					<span className={styles.row} data-flx="soverix-social.admin.report-card.deleted">
						<ProhibitIcon size={remFromPx(16)} data-flx="soverix-social.admin.report-card.deleted-icon" />
						<span className={styles.muted} data-flx="soverix-social.admin.report-card.deleted-text">
							{i18n._(S.adminContentDeleted)}
						</span>
					</span>
				) : (
					<>
						{body.length > 0 && (
							<div
								className={clsx(styles.previewBody, !expanded && long && styles.clamped)}
								data-flx="soverix-social.admin.report-card.body"
							>
								{body}
							</div>
						)}
						{long && (
							<button
								type="button"
								className={styles.linkButton}
								onClick={() => setExpanded((value) => !value)}
								data-flx="soverix-social.admin.report-card.toggle-body"
							>
								{i18n._(expanded ? S.adminShowLess : S.adminShowMore)}
							</button>
						)}
						{report.target.media.length > 0 && (
							<div className={styles.thumbs} data-flx="soverix-social.admin.report-card.thumbs">
								{report.target.media.map((item) => {
									const url = resolveSocialUrl(item.url);
									return (
										<a
											key={item.id}
											className={styles.thumb}
											href={url}
											target="_blank"
											rel="noreferrer noopener"
											data-flx="soverix-social.admin.report-card.thumb"
										>
											<img src={url} alt="" loading="lazy" data-flx="soverix-social.admin.report-card.thumb-img" />
										</a>
									);
								})}
							</div>
						)}
					</>
				)}
			</div>
			{report.status === 'open' ? (
				<div className={styles.actions} data-flx="soverix-social.admin.report-card.actions">
					{!report.target.deleted && (
						<Button
							small
							fitContent
							variant="danger"
							disabled={busy}
							leftIcon={
								<TrashIcon size={remFromPx(14)} weight="bold" data-flx="soverix-social.admin.report-card.trash-icon" />
							}
							onClick={confirmDelete}
							data-flx="soverix-social.admin.report-card.button.delete"
						>
							{i18n._(S.adminDeleteContent)}
						</Button>
					)}
					<span className={styles.actionsEnd} data-flx="soverix-social.admin.report-card.actions-end">
						<Button
							small
							fitContent
							variant="secondary"
							leftIcon={
								<ShieldCheckIcon
									size={remFromPx(14)}
									weight="bold"
									data-flx="soverix-social.admin.report-card.shield-icon"
								/>
							}
							onClick={() => openModUserModal(report.target_author_id)}
							data-flx="soverix-social.admin.report-card.button.moderate"
						>
							{i18n._(S.menuModerateUser)}
						</Button>
						<Button
							small
							fitContent
							variant="secondary"
							disabled={busy}
							leftIcon={<XIcon size={remFromPx(14)} weight="bold" data-flx="soverix-social.admin.report-card.x-icon" />}
							onClick={() => void run(() => SocialApi.mod.handleReport(report.id, 'dismissed'))}
							data-flx="soverix-social.admin.report-card.button.dismiss"
						>
							{i18n._(S.adminDismiss)}
						</Button>
						<Button
							small
							fitContent
							submitting={busy}
							leftIcon={
								<CheckIcon size={remFromPx(14)} weight="bold" data-flx="soverix-social.admin.report-card.check-icon" />
							}
							onClick={() => void run(() => SocialApi.mod.handleReport(report.id, 'resolved'))}
							data-flx="soverix-social.admin.report-card.button.resolve"
						>
							{i18n._(S.adminResolve)}
						</Button>
					</span>
				</div>
			) : (
				<div className={clsx(styles.actions, styles.muted)} data-flx="soverix-social.admin.report-card.handled">
					<span data-flx="soverix-social.admin.report-card.handled-status">
						{i18n._(S.adminHandled, {
							status: i18n._(report.status === 'resolved' ? S.adminStatusResolved : S.adminStatusDismissed),
						})}
					</span>
					{report.handled_by && (
						<UserChip userId={report.handled_by} data-flx="soverix-social.admin.report-card.handled-by" />
					)}
					{report.handled_at && (
						<TimeAgo iso={report.handled_at} data-flx="soverix-social.admin.report-card.handled-at" />
					)}
					{report.resolution && <span data-flx="soverix-social.admin.report-card.resolution">{report.resolution}</span>}
				</div>
			)}
		</article>
	);
});

export const ReportsView = observer(() => {
	const {i18n} = useLingui();
	const [status, setStatus] = useState<Status>('open');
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
	const openCount = SocialFeed.me?.open_reports ?? 0;
	const empty = EMPTY[status];
	return (
		<SettingsTabContainer data-flx="soverix-social.admin.reports-view.container">
			<SettingsTabContent data-flx="soverix-social.admin.reports-view.content">
				<p className={styles.intro} data-flx="soverix-social.admin.reports-view.intro">
					{i18n._(S.adminReportsDescription)}
				</p>
				<SettingsTabSection data-flx="soverix-social.admin.reports-view.section">
					<SegmentedTabs
						tabs={[
							{
								id: 'open',
								label: openCount > 0 ? `${i18n._(S.adminStatusOpen)} (${openCount})` : i18n._(S.adminStatusOpen),
							},
							{id: 'resolved', label: i18n._(S.adminStatusResolved)},
							{id: 'dismissed', label: i18n._(S.adminStatusDismissed)},
						]}
						selectedTab={status}
						onTabChange={setStatus}
						ariaLabel={i18n._(S.adminTabReports)}
						data-flx="soverix-social.admin.reports-view.segmented-tabs"
					/>
					<div className={styles.stack} data-flx="soverix-social.admin.reports-view.list">
						{paged.items?.map((report) => (
							<ReportCard
								key={report.id}
								report={report}
								onChanged={() => void paged.reload()}
								data-flx="soverix-social.admin.reports-view.report-card"
							/>
						))}
					</div>
					{paged.items?.length === 0 && (
						<EmptyState
							icon={empty.icon}
							title={i18n._(empty.title)}
							hint={empty.hint ? i18n._(empty.hint) : undefined}
							data-flx="soverix-social.admin.reports-view.empty"
						/>
					)}
					<PagedState paged={paged} data-flx="soverix-social.admin.reports-view.paged-state" />
				</SettingsTabSection>
			</SettingsTabContent>
		</SettingsTabContainer>
	);
});
