// SPDX-License-Identifier: AGPL-3.0-or-later

import * as Modal from '@app/features/app/components/dialogs/Modal';
import {failureCode} from '@app/features/platform/utils/ResponseInspection';
import {ApplicationApi, applicationErrorText} from '@app/features/soverix_applications/ApplicationApi';
import {applicationText} from '@app/features/soverix_applications/ApplicationMessages';
import {AnswerList} from '@app/features/soverix_applications/ApplicationQuestions';
import {ApplicationStatus} from '@app/features/soverix_applications/ApplicationStatus';
import Applications from '@app/features/soverix_applications/Applications';
import styles from '@app/features/soverix_applications/Applications.module.css';
import automationStyles from '@app/features/soverix_automation/Automation.module.css';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {Avatar} from '@app/features/ui/components/Avatar';
import {Textarea} from '@app/features/ui/components/form/FormInput';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {Spinner} from '@app/features/ui/components/Spinner';
import {SegmentedTabs} from '@app/features/ui/segmented_tabs/SegmentedTabs';
import Users from '@app/features/user/state/Users';
import {getFormattedDateTime, getFormattedShortDate} from '@app/features/user/utils/DateFormatting';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import {formatUserTag} from '@app/features/user/utils/UserTagUtils';
import {
	SoverixApplicationErrorCodes as Codes,
	SOVERIX_APPLICATION_LISTS,
	SOVERIX_APPLICATION_REASON_MAX_LENGTH,
	type SoverixApplicationAction,
	type SoverixApplicationList,
} from '@fluxer/constants/src/SoverixApplicationConstants';
import type {
	SoverixApplicationDecisionResponse,
	SoverixApplicationListResponse,
	SoverixApplicationPerson,
	SoverixReviewedApplication,
} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';
import {useLingui} from '@lingui/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useRef, useState} from 'react';

const LISTS = Object.keys(SOVERIX_APPLICATION_LISTS) as Array<SoverixApplicationList>;

const nameOf = ({user}: SoverixApplicationPerson): string =>
	user ? NicknameUtils.getDisplayName(user) : applicationText('deletedUser');

type Decide = (action: SoverixApplicationAction, reason: string | null, shareReason: boolean) => Promise<void>;

const ReasonModal: React.FC<{action: 'reject' | 'ban'; name: string; decide: Decide}> = observer(
	({action, name, decide}) => {
		useLingui();
		const [reason, setReason] = useState('');
		const [shared, setShared] = useState(false);
		const [busy, setBusy] = useState(false);
		const label = applicationText(`${action}Action`);
		const submit = async () => {
			setBusy(true);
			// The list shows how it went.
			await decide(action, reason.trim() || null, shared);
			ModalCommands.pop();
		};
		return (
			<Modal.Root size="small" centered data-flx="soverix-applications.reason-modal.root">
				<Modal.Header
					title={applicationText('decideFor', {action: label, name})}
					data-flx="soverix-applications.reason-modal.header"
				/>
				<Modal.Content data-flx="soverix-applications.reason-modal.content">
					<Modal.ContentLayout data-flx="soverix-applications.reason-modal.layout">
						<div className={automationStyles.section} data-flx="soverix-applications.reason-modal.section">
							<p className={styles.answerText} data-flx="soverix-applications.reason-modal.text">
								{applicationText(`${action}Text`)}
							</p>
							<Textarea
								label={applicationText('reasonLabel')}
								value={reason}
								onChange={(event) => setReason(event.target.value)}
								minRows={3}
								maxRows={8}
								maxLength={SOVERIX_APPLICATION_REASON_MAX_LENGTH}
								showCharacterCount
								disabled={busy}
								data-flx="soverix-applications.reason-modal.reason"
							/>
							<Switch
								label={applicationText('shareReason')}
								description={applicationText('shareReasonNote')}
								value={shared}
								onChange={setShared}
								disabled={busy}
								data-flx="soverix-applications.reason-modal.share"
							/>
						</div>
					</Modal.ContentLayout>
				</Modal.Content>
				<Modal.Footer data-flx="soverix-applications.reason-modal.footer">
					<Button
						variant="secondary"
						onClick={() => ModalCommands.pop()}
						disabled={busy}
						data-flx="soverix-applications.reason-modal.cancel"
					>
						{applicationText('cancel')}
					</Button>
					<Button
						variant="danger"
						onClick={() => void submit()}
						submitting={busy}
						data-flx="soverix-applications.reason-modal.submit"
					>
						{label}
					</Button>
				</Modal.Footer>
			</Modal.Root>
		);
	},
);

function outcomeText(action: SoverixApplicationAction, name: string, result: SoverixApplicationDecisionResponse) {
	const {join_problem: joinProblem, ban_failed: banFailed} = result;
	if (action === 'accept') return applicationText(joinProblem ? `join_${joinProblem}` : 'done_joined', {name});
	if (action === 'ban') return applicationText(banFailed ? 'ban_failed' : 'done_banned', {name});
	return applicationText('done_rejected', {name});
}

/** Everything next to the answers. */
function metaLines(application: SoverixReviewedApplication): Array<string> {
	const {status, attempt, created_at, changed_at, until, account_created_at, decided_by: decidedBy} = application;
	const decidedAt = getFormattedDateTime(changed_at);
	return [
		applicationText('sentAt', {date: getFormattedDateTime(created_at)}),
		applicationText('accountSince', {date: getFormattedShortDate(account_created_at)}),
		...(attempt > 1 ? [applicationText('attempt', {count: attempt})] : []),
		...(status === 'open' ? [applicationText('openUntil', {date: getFormattedShortDate(until)})] : []),
		...(status === 'approved' ? [applicationText('joinUntil', {date: getFormattedShortDate(until)})] : []),
		...(decidedBy ? [applicationText('decidedBy', {name: nameOf(decidedBy), date: decidedAt})] : []),
		...(!decidedBy && status !== 'open' && status !== 'rejected'
			? [applicationText('decidedNobody', {date: decidedAt})]
			: []),
	];
}

interface CardProps {
	guildId: string;
	application: SoverixReviewedApplication;
	canBan: boolean;
	disabled: boolean;
	decide: Decide;
}

const Card: React.FC<CardProps> = observer(({guildId, application, canBan, disabled, decide}) => {
	const {applicant, status, answers, reason, reason_shared: isShared, banned} = application;
	const [busy, setBusy] = useState(false);
	const name = nameOf(applicant);
	const user = Users.getUser(applicant.user_id);
	const ask = (action: 'reject' | 'ban') =>
		ModalCommands.push(
			modal(() => (
				<ReasonModal
					action={action}
					name={name}
					decide={decide}
					data-flx="soverix-applications.review-card.reason-modal"
				/>
			)),
		);
	const labelFor = (action: SoverixApplicationAction) =>
		applicationText('decideFor', {action: applicationText(`${action}Action`), name});
	return (
		<article className={styles.box} aria-label={name} data-flx="soverix-applications.review-card.card">
			<header className={styles.community} data-flx="soverix-applications.review-card.header">
				{applicant.user && user && (
					<Avatar user={user} size={40} guildId={guildId} data-flx="soverix-applications.review-card.avatar" />
				)}
				<div className={styles.communityText} data-flx="soverix-applications.review-card.person">
					<span className={styles.communityName} dir="auto" data-flx="soverix-applications.review-card.name">
						{name}
					</span>
					{applicant.user && (
						<span className={styles.meta} data-flx="soverix-applications.review-card.tag">
							{NicknameUtils.formatTagForStreamerMode(formatUserTag(applicant.user))}
						</span>
					)}
				</div>
				{status !== 'open' && <ApplicationStatus status={status} data-flx="soverix-applications.review-card.status" />}
			</header>
			<ul className={styles.metaList} data-flx="soverix-applications.review-card.meta">
				{metaLines(application).map((line) => (
					<li key={line} data-flx="soverix-applications.review-card.meta-line">
						{line}
					</li>
				))}
			</ul>
			{answers ? (
				<AnswerList answers={answers} none="noAnswer" data-flx="soverix-applications.review-card.answers" />
			) : (
				<p className={styles.answerNone} data-flx="soverix-applications.review-card.no-answers">
					{applicationText('answersGone')}
				</p>
			)}
			{reason && (
				<div className={styles.answer} data-flx="soverix-applications.review-card.reason">
					<p className={styles.answerText} dir="auto" data-flx="soverix-applications.review-card.reason-text">
						{applicationText('reason', {reason})}
					</p>
					<span className={styles.meta} data-flx="soverix-applications.review-card.reason-shared">
						{applicationText(isShared ? 'reasonShared' : 'reasonPrivate')}
					</span>
				</div>
			)}
			{banned && (
				<div
					className={clsx(styles.note, styles.noteWarning)}
					role="note"
					data-flx="soverix-applications.review-card.banned"
				>
					{applicationText('bannedNow')}
				</div>
			)}
			{status === 'open' && (
				<div className={automationStyles.row} data-flx="soverix-applications.review-card.actions">
					<Button
						small
						fitContent
						aria-label={labelFor('accept')}
						onClick={async () => {
							setBusy(true);
							await decide('accept', null, false);
							setBusy(false);
						}}
						submitting={busy}
						disabled={disabled || banned || !applicant.user}
						data-flx="soverix-applications.review-card.accept"
					>
						{applicationText('acceptAction')}
					</Button>
					<Button
						variant="secondary"
						small
						fitContent
						aria-label={labelFor('reject')}
						onClick={() => ask('reject')}
						disabled={disabled || busy}
						data-flx="soverix-applications.review-card.reject"
					>
						{applicationText('rejectAction')}
					</Button>
					{canBan && !banned && applicant.user && (
						<Button
							variant="secondary"
							small
							fitContent
							aria-label={labelFor('ban')}
							onClick={() => ask('ban')}
							disabled={disabled || busy}
							data-flx="soverix-applications.review-card.ban"
						>
							{applicationText('banAction')}
						</Button>
					)}
				</div>
			)}
		</article>
	);
});

/** For whoever decides: the applications of a community. The oldest open one comes first. */
export const ReviewList: React.FC<{guildId: string}> = observer(({guildId}) => {
	useLingui();
	const [list, setList] = useState<SoverixApplicationList>('open');
	const [page, setPage] = useState<SoverixApplicationListResponse | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [outcome, setOutcome] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	// Only the answer to the last question counts.
	const question = useRef(0);
	const load = useCallback(
		async (after: string | null) => {
			const current = ++question.current;
			setLoading(true);
			try {
				const loaded = await ApplicationApi.list(guildId, list, after);
				if (question.current !== current) return;
				Users.cacheUsers(loaded.applications.flatMap(({applicant}) => applicant.user ?? []));
				setPage((shown) =>
					after === null || !shown
						? loaded
						: {...loaded, applications: [...shown.applications, ...loaded.applications]},
				);
				setError(null);
				Applications.setOpenCount(guildId, loaded.open);
			} catch (failure) {
				if (question.current !== current) return;
				const isDenied = applicationErrorText(failure) === applicationText('errorPermission');
				setError(isDenied ? applicationText('reviewDenied') : applicationErrorText(failure));
			} finally {
				if (question.current === current) setLoading(false);
			}
		},
		[guildId, list],
	);
	useEffect(() => {
		setPage(null);
		void load(null);
		return () => {
			question.current++;
		};
	}, [load]);
	const decide =
		({application_id: applicationId, applicant}: SoverixReviewedApplication): Decide =>
		async (action, reason, shareReason) => {
			setError(null);
			setOutcome(null);
			try {
				const result = await ApplicationApi.decide(guildId, applicant.user_id, {
					application_id: applicationId,
					action,
					reason,
					share_reason: shareReason,
				});
				setOutcome(outcomeText(action, nameOf(applicant), result));
				setPage(
					(shown) =>
						shown && {
							...shown,
							open: Math.max(0, shown.open - 1),
							applications: shown.applications.filter(({application_id: id}) => id !== applicationId),
						},
				);
				Applications.setOpenCount(guildId, Math.max(0, (Applications.openCount(guildId) ?? 1) - 1));
			} catch (failure) {
				const code = failureCode(failure);
				const isOver = code === Codes.ALREADY_DECIDED || code === Codes.UNKNOWN;
				if (isOver || code === Codes.APPLICANT_BANNED || code === Codes.APPLICANT_GONE) await load(null);
				setError(isOver ? applicationText('errorAlready') : applicationErrorText(failure));
			}
		};
	return (
		<div className={styles.review} data-flx="soverix-applications.review-list.root">
			<p className={automationStyles.muted} data-flx="soverix-applications.review-list.privacy">
				{applicationText('reviewPrivacy')}
			</p>
			<SegmentedTabs
				tabs={LISTS.map((id) => ({
					id,
					label: `${applicationText(`list_${id}`)}${id === 'open' && page?.open ? ` (${page.open})` : ''}`,
				}))}
				selectedTab={list}
				onTabChange={(next) => {
					setOutcome(null);
					setError(null);
					setList(next);
				}}
				ariaLabel={applicationText('navLabel')}
				data-flx="soverix-applications.review-list.tabs"
			/>
			{(outcome || error) && (
				<div className={styles.outcome} data-flx="soverix-applications.review-list.message">
					{outcome && (
						<div className={styles.note} role="status" data-flx="soverix-applications.review-list.outcome">
							{outcome}
						</div>
					)}
					{error && (
						<div
							className={clsx(styles.note, styles.noteError)}
							role="alert"
							data-flx="soverix-applications.review-list.error"
						>
							{error}
						</div>
					)}
				</div>
			)}
			{list !== 'open' && page?.since && (
				<p className={automationStyles.muted} data-flx="soverix-applications.review-list.since">
					{applicationText('reviewSince', {date: getFormattedShortDate(page.since)})}
				</p>
			)}
			{!page && !error && <Spinner data-flx="soverix-applications.review-list.spinner" />}
			{page?.applications.length === 0 && page.next === null && (
				<p className={automationStyles.muted} role="status" data-flx="soverix-applications.review-list.empty">
					{applicationText(`empty_${list}`)}
				</p>
			)}
			{page?.applications.map((application) => (
				<Card
					key={application.application_id}
					guildId={guildId}
					application={application}
					canBan={page.can_ban}
					disabled={loading}
					decide={decide(application)}
					data-flx="soverix-applications.review-list.card"
				/>
			))}
			{(page?.next != null || error) && (
				<Button
					variant="secondary"
					fitContent
					onClick={() => void load(error ? null : (page?.next ?? null))}
					submitting={loading}
					data-flx="soverix-applications.review-list.more"
				>
					{applicationText(error ? 'reload' : 'loadMore')}
				</Button>
			)}
		</div>
	);
});
