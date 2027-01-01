// SPDX-License-Identifier: AGPL-3.0-or-later

import {type SocialPoll as Poll, SocialApi, type SocialPost} from '@app/features/soverix_social/api/SocialApi';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {
	describeSocialError,
	formatAbsolute,
	formatRelative,
	isBlockedByMe,
	SocialAvatar,
	SocialProfileLink,
	SocialUserName,
} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialFeed} from '@app/features/soverix_social/state/SocialFeed';
import {SocialUsers} from '@app/features/soverix_social/state/SocialUsers';
import {Button} from '@app/features/ui/button/Button';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {useLingui} from '@lingui/react/macro';
import {CheckCircleIcon} from '@phosphor-icons/react';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import {useEffect, useState} from 'react';

/** setTimeout's ceiling; a later deadline is picked up by the regular feed refresh. */
const MAX_TIMER_MS = 2_147_483_647;

const PollVoters = observer(
	({pollId, optionId, label, onClose}: {pollId: string; optionId: string; label: string; onClose: () => void}) => {
		const {i18n} = useLingui();
		const [users, setUsers] = useState<Array<string> | null>(null);
		const [failed, setFailed] = useState<string | null>(null);
		useEffect(() => {
			let cancelled = false;
			SocialApi.pollVoters(pollId, optionId)
				.then((result) => {
					if (cancelled) return;
					const ids = result.users.map((entry) => entry.user_id);
					SocialUsers.ensure(ids);
					setUsers(ids);
				})
				.catch((error: unknown) => {
					if (!cancelled) setFailed(describeSocialError(i18n, error));
				});
			return () => {
				cancelled = true;
			};
		}, [pollId, optionId, i18n]);
		return (
			<div className={styles.likers} data-flx="soverix-social.poll-voters.likers">
				<div className={styles.likersHeader} data-flx="soverix-social.poll-voters.likers-header">
					<span data-flx="soverix-social.poll-voters.title">{i18n._(S.pollVotersOf, {option: label})}</span>
					<button
						type="button"
						className={styles.linkButton}
						onClick={onClose}
						aria-label={i18n._(S.close)}
						data-flx="soverix-social.poll-voters.link-button.close"
					>
						×
					</button>
				</div>
				{failed !== null && (
					<span className={styles.muted} data-flx="soverix-social.poll-voters.error">
						{failed}
					</span>
				)}
				{users
					?.filter((userId) => !isBlockedByMe(userId))
					.map((userId) => (
						<SocialProfileLink
							key={userId}
							userId={userId}
							className={styles.likerRow}
							data-flx="soverix-social.poll-voters.social-profile-link"
						>
							<SocialAvatar userId={userId} size={24} data-flx="soverix-social.poll-voters.social-avatar" />
							<SocialUserName userId={userId} data-flx="soverix-social.poll-voters.social-user-name" />
						</SocialProfileLink>
					))}
			</div>
		);
	},
);

/**
 * A post's poll. Before voting the options are choices; afterwards (or when closed, or for the
 * author) they show the results. Results stay hidden from everyone else until they vote.
 */
export const SocialPoll = observer(({post, poll}: {post: SocialPost; poll: Poll}) => {
	const {i18n} = useLingui();
	const [changing, setChanging] = useState(false);
	const [selected, setSelected] = useState<ReadonlyArray<string>>([]);
	const [busy, setBusy] = useState(false);
	const [votersOf, setVotersOf] = useState<string | null>(null);

	const voted = poll.my_option_ids.length > 0;
	const voting = poll.can_vote && (!voted || changing);

	// When the deadline passes while the post is on screen, fetch the final state once.
	useEffect(() => {
		if (poll.closed || poll.ends_at === null) return;
		const delay = new Date(poll.ends_at).getTime() - Date.now() + 1000;
		if (delay > MAX_TIMER_MS) return;
		const timer = setTimeout(() => void SocialFeed.reloadPost(post.id), Math.max(1000, delay));
		return () => clearTimeout(timer);
	}, [poll.closed, poll.ends_at, post.id]);

	useEffect(() => {
		if (!poll.can_vote) setChanging(false);
	}, [poll.can_vote]);

	const run = async (action: () => Promise<unknown>) => {
		setBusy(true);
		try {
			await action();
			setChanging(false);
			setSelected([]);
		} catch (error) {
			ToastCommands.error(describeSocialError(i18n, error));
		} finally {
			setBusy(false);
		}
	};
	const vote = (optionIds: ReadonlyArray<string>) => run(() => SocialFeed.vote(post.id, poll.id, optionIds));
	const withdraw = () => run(() => SocialFeed.unvote(post.id, poll.id));

	const startChanging = () => {
		setSelected(poll.multiple_choice ? poll.my_option_ids : []);
		setChanging(true);
	};

	const toggle = (optionId: string) =>
		setSelected((current) =>
			current.includes(optionId) ? current.filter((id) => id !== optionId) : [...current, optionId],
		);

	const percent = new Intl.NumberFormat(i18n.locale, {style: 'percent', maximumFractionDigits: 0});
	const total = poll.voter_count ?? 0;
	const votersOption = poll.options.find((option) => option.id === votersOf);

	return (
		<div
			className={styles.poll}
			role="group"
			aria-label={i18n._(S.pollTitle)}
			data-flx="soverix-social.social-poll.poll"
		>
			<ul className={styles.pollOptions} data-flx="soverix-social.social-poll.poll-options">
				{poll.options.map((option) => {
					const mine = poll.my_option_ids.includes(option.id);
					const share = poll.results_visible && option.vote_count !== null && total > 0 ? option.vote_count / total : 0;
					const checked = poll.multiple_choice ? selected.includes(option.id) : false;
					const content = (
						<>
							{poll.results_visible && (
								<span
									className={clsx(styles.pollBar, mine && styles.pollBarMine)}
									style={{width: `${Math.round(share * 100)}%`}}
									aria-hidden="true"
									data-flx="soverix-social.social-poll.poll-bar"
								/>
							)}
							<span className={styles.pollLabel} data-flx="soverix-social.social-poll.poll-label">
								{voting && poll.multiple_choice && (
									<input
										type="checkbox"
										checked={checked}
										onChange={() => toggle(option.id)}
										disabled={busy}
										data-flx="soverix-social.social-poll.input.option"
									/>
								)}
								{option.label}
								{mine && (
									<CheckCircleIcon
										size="1em"
										weight="fill"
										className={styles.pollMine}
										aria-label={i18n._(S.pollYourChoice)}
										data-flx="soverix-social.social-poll.check-circle-icon"
									/>
								)}
							</span>
							{poll.results_visible && (
								<span className={styles.pollShare} data-flx="soverix-social.social-poll.poll-share">
									{percent.format(share)}
								</span>
							)}
						</>
					);
					return (
						<li key={option.id} className={styles.pollOptionRow} data-flx="soverix-social.social-poll.poll-option-row">
							{voting && !poll.multiple_choice && (
								<button
									type="button"
									className={clsx(styles.pollOption, styles.pollOptionInteractive)}
									onClick={() => void vote([option.id])}
									disabled={busy}
									aria-pressed={mine}
									data-flx="soverix-social.social-poll.poll-option.vote"
								>
									{content}
								</button>
							)}
							{voting && poll.multiple_choice && (
								// biome-ignore lint/a11y/noLabelWithoutControl: the checkbox is inside `content`
								<label
									className={clsx(styles.pollOption, styles.pollOptionInteractive)}
									data-flx="soverix-social.social-poll.poll-option.toggle"
								>
									{content}
								</label>
							)}
							{!voting && (
								<div className={styles.pollOption} data-flx="soverix-social.social-poll.poll-option">
									{content}
								</div>
							)}
							{poll.results_visible && option.vote_count !== null && (
								<button
									type="button"
									className={styles.linkButton}
									disabled={!poll.show_voters || option.vote_count === 0}
									onClick={() => setVotersOf((current) => (current === option.id ? null : option.id))}
									title={poll.show_voters ? i18n._(S.pollShowVotersOf) : undefined}
									data-flx="soverix-social.social-poll.link-button.voters"
								>
									{option.vote_count}
								</button>
							)}
						</li>
					);
				})}
			</ul>
			{votersOption && (
				<PollVoters
					pollId={poll.id}
					optionId={votersOption.id}
					label={votersOption.label}
					onClose={() => setVotersOf(null)}
					data-flx="soverix-social.social-poll.poll-voters"
				/>
			)}
			<div className={styles.pollFooter} data-flx="soverix-social.social-poll.poll-footer">
				{poll.voter_count !== null && (
					<span className={styles.muted} data-flx="soverix-social.social-poll.voter-count">
						{i18n._(S.pollVoterCount, {count: poll.voter_count})}
					</span>
				)}
				{poll.closed && (
					<span
						className={styles.muted}
						title={
							poll.closed_at ? i18n._(S.pollClosedAt, {date: formatAbsolute(i18n.locale, poll.closed_at)}) : undefined
						}
						data-flx="soverix-social.social-poll.final"
					>
						{i18n._(S.pollFinal)}
					</span>
				)}
				{!poll.closed && poll.ends_at !== null && (
					<span
						className={styles.muted}
						title={formatAbsolute(i18n.locale, poll.ends_at)}
						data-flx="soverix-social.social-poll.ends-in"
					>
						{i18n._(S.pollEndsIn, {time: formatRelative(i18n.locale, poll.ends_at)})}
					</span>
				)}
				{!poll.results_visible && (
					<span className={styles.muted} data-flx="soverix-social.social-poll.results-hidden">
						{i18n._(S.pollResultsHidden)}
					</span>
				)}
				{voting && poll.multiple_choice && (
					<span className={styles.muted} data-flx="soverix-social.social-poll.multiple-hint">
						{i18n._(S.pollMultipleHint)}
					</span>
				)}
				{voting && poll.show_voters && (
					<span className={styles.muted} data-flx="soverix-social.social-poll.voters-public">
						{i18n._(S.pollVotersPublic)}
					</span>
				)}
				<span className={styles.pollActions} data-flx="soverix-social.social-poll.poll-actions">
					{voting && changing && (
						<Button
							small
							fitContent
							variant="secondary"
							disabled={busy}
							onClick={() => setChanging(false)}
							data-flx="soverix-social.social-poll.button.cancel-change"
						>
							{i18n._(S.cancel)}
						</Button>
					)}
					{voting && poll.multiple_choice && (
						<Button
							small
							fitContent
							disabled={selected.length === 0}
							submitting={busy}
							onClick={() => void vote(selected)}
							data-flx="soverix-social.social-poll.button.vote"
						>
							{i18n._(S.pollVote)}
						</Button>
					)}
					{!voting && voted && poll.can_vote && (
						<>
							<button
								type="button"
								className={styles.linkButton}
								onClick={startChanging}
								disabled={busy}
								data-flx="soverix-social.social-poll.link-button.change"
							>
								{i18n._(S.pollChangeVote)}
							</button>
							<button
								type="button"
								className={styles.linkButton}
								onClick={() => void withdraw()}
								disabled={busy}
								data-flx="soverix-social.social-poll.link-button.withdraw"
							>
								{i18n._(S.pollWithdraw)}
							</button>
						</>
					)}
				</span>
			</div>
		</div>
	);
});
