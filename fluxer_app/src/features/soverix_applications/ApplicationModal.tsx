// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import * as Modal from '@app/features/app/components/dialogs/Modal';
import {promptForAccountTier} from '@app/features/auth/utils/AccountTierPrompt';
import {openGuildWhenAvailable} from '@app/features/guild/commands/GuildVisitCommands';
import {GuildIcon} from '@app/features/guild/components/popouts/GuildIcon';
import Guilds from '@app/features/guild/state/Guilds';
import * as NavigationCommands from '@app/features/navigation/commands/NavigationCommands';
import {failureCode, failureContext} from '@app/features/platform/utils/ResponseInspection';
import {
	ApplicationApi,
	type ApplicationTarget,
	applicationErrorText,
} from '@app/features/soverix_applications/ApplicationApi';
import {
	type DraftAnswers,
	loadApplicationDraft,
	saveApplicationDraft,
} from '@app/features/soverix_applications/ApplicationDrafts';
import {applicationText} from '@app/features/soverix_applications/ApplicationMessages';
import {AnswerList, QuestionField} from '@app/features/soverix_applications/ApplicationQuestions';
import {ApplicationStatus} from '@app/features/soverix_applications/ApplicationStatus';
import Applications from '@app/features/soverix_applications/Applications';
import styles from '@app/features/soverix_applications/Applications.module.css';
import automationStyles from '@app/features/soverix_automation/Automation.module.css';
import onboardingStyles from '@app/features/soverix_onboarding/Onboarding.module.css';
import {OnboardingProgress, OnboardingStep} from '@app/features/soverix_onboarding/OnboardingStep';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {Spinner} from '@app/features/ui/components/Spinner';
import {getFormattedDateTime, getFormattedShortDate} from '@app/features/user/utils/DateFormatting';
import {SoverixApplicationErrorCodes as Codes} from '@fluxer/constants/src/SoverixApplicationConstants';
import {
	findSoverixAnswerProblem,
	normalizeSoverixAnswer,
	type SoverixAnswerProblem,
} from '@fluxer/constants/src/SoverixApplicationRules';
import type {
	SoverixAnsweredQuestion,
	SoverixApplicationForm,
	SoverixApplicationReaders,
	SoverixOwnApplication,
	SoverixQuestion,
} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';
import {useLingui} from '@lingui/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useId, useRef, useState} from 'react';

const MODAL_KEY = 'soverix-application';
const close = () => ModalCommands.popWithKey(MODAL_KEY);

type Step = 'intro' | 'rules' | 'questions' | 'summary';

const NEXT_LABEL = {intro: 'next', rules: 'accept', questions: 'next', summary: 'send'} as const;

const stepsOf = ({intro, image, rules_version: rulesVersion}: SoverixApplicationForm): Array<Step> => [
	...(intro || image ? (['intro'] as const) : []),
	...(rulesVersion !== null ? (['rules'] as const) : []),
	'questions',
	'summary',
];

/** What would be sent for the question. An answer to an earlier version of it may not fit any more. */
const answerOf = (question: SoverixQuestion, answers: DraftAnswers) => {
	const given = answers[question.id];
	const chosen = Array.isArray(given) ? given.filter((option) => question.options.includes(option)) : given;
	return normalizeSoverixAnswer(
		question,
		question.type === 'single' && Array.isArray(chosen) ? chosen.slice(0, 1) : chosen,
	);
};

const problemOf = (question: SoverixQuestion, answers: DraftAnswers) =>
	findSoverixAnswerProblem(question, answerOf(question, answers));

const Readers: React.FC<{readers: SoverixApplicationReaders}> = observer(({readers}) => {
	const {role_names: roles, user_count: count} = readers;
	return (
		<section className={styles.box} data-flx="soverix-applications.readers.box">
			<h3 className={styles.boxTitle} data-flx="soverix-applications.readers.title">
				{applicationText('readersTitle')}
			</h3>
			<ul className={styles.readers} data-flx="soverix-applications.readers.list">
				<li data-flx="soverix-applications.readers.owner">{applicationText('readersOwner')}</li>
				{roles.length > 0 && (
					<li dir="auto" data-flx="soverix-applications.readers.roles">
						{applicationText('readersRoles', {roles: roles.join(', ')})}
					</li>
				)}
				{count > 0 && (
					<li data-flx="soverix-applications.readers.members">
						{count === 1 ? applicationText('readersOne') : applicationText('readersMany', {count})}
					</li>
				)}
			</ul>
			<p className={onboardingStyles.muted} data-flx="soverix-applications.readers.operator">
				{applicationText('readersOperator')} {applicationText('keptNote')}
			</p>
		</section>
	);
});

interface FormProps {
	form: SoverixApplicationForm;
	invite: string | null;
	/** Gets the questions as they are now. */
	reload: () => Promise<void>;
	onSent: (application: SoverixOwnApplication) => void;
}

const Form: React.FC<FormProps> = observer(({form, invite, reload, onSent}) => {
	const guildId = form.guild.id;
	const [answers, setAnswers] = useState(() => loadApplicationDraft(guildId));
	const [restored] = useState(() => Object.keys(answers).length > 0);
	const [index, setIndex] = useState(0);
	const [checked, setChecked] = useState(false);
	const [refused, setRefused] = useState<Record<string, SoverixAnswerProblem>>({});
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const titleRef = useRef<HTMLHeadingElement>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	const titleId = useId();
	const steps = stepsOf(form);
	const current = Math.min(index, steps.length - 1);
	const step = steps[current]!;
	const problemFor = (question: SoverixQuestion) => refused[question.id] ?? problemOf(question, answers);

	const show = (next: number) => {
		setIndex(next);
		scrollRef.current?.scrollTo({top: 0});
		requestAnimationFrame(() => titleRef.current?.focus());
	};
	const change = (id: string, answer: string | Array<string>) => {
		const changed = {...answers, [id]: answer};
		setAnswers(changed);
		saveApplicationDraft(guildId, changed);
		if (form.questions.every((question) => problemOf(question, changed) === null)) setError(null);
		if (refused[id]) {
			const {[id]: _fixed, ...others} = refused;
			setRefused(others);
		}
	};
	const showProblems = () => {
		setChecked(true);
		setError(applicationText('problems'));
		requestAnimationFrame(() =>
			scrollRef.current
				?.querySelector<HTMLElement>('[role="alert"]')
				?.closest('[data-question]')
				?.scrollIntoView({block: 'center'}),
		);
	};
	const send = async () => {
		setBusy(true);
		setError(null);
		try {
			const application = await ApplicationApi.send({
				...(invite && {invite}),
				guild_id: guildId,
				form_version: form.form_version,
				rules_version: form.rules_version,
				answers: form.questions.flatMap((question) => {
					const answer = answerOf(question, answers);
					return answer === null ? [] : [{id: question.id, answer: typeof answer === 'string' ? answer : [...answer]}];
				}),
			});
			saveApplicationDraft(guildId, {});
			onSent(application);
			return;
		} catch (failure) {
			const code = failureCode(failure);
			if (promptForAccountTier(failure, () => void send())) return;
			if (code === Codes.FORM_CHANGED || code === Codes.RULES_NOT_ACCEPTED) {
				await reload();
				show(0);
			} else if (code === Codes.PAUSED || code === Codes.ALREADY_OPEN) {
				await reload();
			} else if (code === Codes.ANSWER_INVALID) {
				const {question_id: id, problem} = failureContext(failure) ?? {};
				if (typeof id === 'string') setRefused({[id]: problem as SoverixAnswerProblem});
				setIndex(steps.indexOf('questions'));
				showProblems();
				return;
			}
			const retryAt = failureContext(failure)?.retry_at;
			setError(
				code === Codes.TOO_EARLY && typeof retryAt === 'string'
					? applicationText('reapplyAt', {date: getFormattedDateTime(retryAt)})
					: applicationErrorText(failure),
			);
		} finally {
			setBusy(false);
		}
	};
	const goOn = () => {
		if (step === 'summary') return void send();
		if (step === 'questions' && form.questions.some(problemFor)) return showProblems();
		setError(null);
		show(current + 1);
	};
	const noChange = () => {};
	return (
		<>
			<div
				ref={scrollRef}
				className={clsx(onboardingStyles.scroller, styles.scroller)}
				data-flx="soverix-applications.form.scroller"
			>
				<div className={onboardingStyles.inner} data-flx="soverix-applications.form.inner">
					<OnboardingProgress index={current} count={steps.length} data-flx="soverix-applications.form.progress" />
					{(step === 'intro' || step === 'rules') && (
						<OnboardingStep
							key={step}
							guildId={guildId}
							section={step === 'intro' ? {type: 'intro', ...form.intro} : {type: 'rules', rules: form.rules}}
							image={form.image}
							state={null}
							onState={noChange}
							titleId={titleId}
							titleRef={titleRef}
							data-flx="soverix-applications.form.onboarding-step"
						/>
					)}
					{(step === 'questions' || step === 'summary') && (
						<section
							className={onboardingStyles.step}
							aria-labelledby={titleId}
							data-flx="soverix-applications.form.step"
						>
							<h2
								id={titleId}
								ref={titleRef}
								tabIndex={-1}
								className={onboardingStyles.title}
								data-flx="soverix-applications.form.title"
							>
								{applicationText(`step_${step}`)}
							</h2>
							{step === 'questions' && (
								<>
									<p className={onboardingStyles.muted} data-flx="soverix-applications.form.note">
										{applicationText('questionsNote')} {applicationText(restored ? 'draftRestored' : 'draftNote')}
									</p>
									<div className={styles.questions} data-flx="soverix-applications.form.questions">
										{form.questions.map((question) => (
											<QuestionField
												key={question.id}
												question={question}
												answer={answers[question.id]}
												onChange={(answer) => change(question.id, answer)}
												problem={checked ? problemFor(question) : null}
												data-flx="soverix-applications.form.question"
											/>
										))}
									</div>
								</>
							)}
							{step === 'summary' && (
								<>
									<AnswerList
										answers={form.questions.map((question) => ({
											...question,
											answer: answerOf(question, answers) as SoverixAnsweredQuestion['answer'],
										}))}
										none="noOwnAnswer"
										data-flx="soverix-applications.form.answers"
									/>
									<Readers readers={form.readers} data-flx="soverix-applications.form.readers" />
								</>
							)}
						</section>
					)}
				</div>
			</div>
			<footer className={onboardingStyles.footer} data-flx="soverix-applications.form.footer">
				{error && (
					<div
						className={clsx(automationStyles.error, styles.footerError)}
						role="alert"
						data-flx="soverix-applications.form.error"
					>
						{error}
					</div>
				)}
				<div className={onboardingStyles.actions} data-flx="soverix-applications.form.actions">
					{current > 0 && (
						<Button
							variant="secondary"
							fitContent
							onClick={() => {
								setError(null);
								show(current - 1);
							}}
							disabled={busy}
							data-flx="soverix-applications.form.back"
						>
							{applicationText(step === 'summary' ? 'edit' : 'back')}
						</Button>
					)}
					<span className={onboardingStyles.spacer} data-flx="soverix-applications.form.spacer" />
					<Button fitContent onClick={goOn} submitting={busy} data-flx="soverix-applications.form.next">
						{applicationText(NEXT_LABEL[step])}
					</Button>
				</div>
			</footer>
		</>
	);
});

interface StateProps {
	application: SoverixOwnApplication;
	/** Why they cannot apply again now, or null. */
	paused: SoverixApplicationForm['paused'];
	/** Missing: there is no form. */
	onReapply?: () => void;
}

const State: React.FC<StateProps> = observer(({application, paused, onReapply}) => {
	const {guild, status, reason, answers, until, created_at: createdAt, reapply_at: reapplyAt} = application;
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const isWaiting = reapplyAt !== null && Date.parse(reapplyAt) > Date.now();
	const run = async (action: () => Promise<void>) => {
		setBusy(true);
		setError(null);
		try {
			await action();
		} catch (failure) {
			setError(applicationErrorText(failure));
			void Applications.ensure(0);
		} finally {
			setBusy(false);
		}
	};
	const join = () =>
		run(async () => {
			try {
				await ApplicationApi.join(guild.id);
			} catch (failure) {
				if (promptForAccountTier(failure, () => void join())) return;
				throw failure;
			}
			close();
			await openGuildWhenAvailable(guild.id);
		});
	const withdraw = () =>
		ModalCommands.push(
			modal(() => (
				<ConfirmModal
					title={applicationText('withdrawTitle')}
					description={applicationText('withdrawText')}
					primaryText={applicationText('withdraw')}
					primaryVariant="danger"
					onPrimary={() =>
						run(async () => Applications.setApplication(guild.id, await ApplicationApi.withdraw(guild.id)))
					}
					data-flx="soverix-applications.state.withdraw-modal"
				/>
			)),
		);
	return (
		<div className={clsx(onboardingStyles.scroller, styles.scroller)} data-flx="soverix-applications.state.scroller">
			<div className={onboardingStyles.inner} data-flx="soverix-applications.state.inner">
				<div className={styles.community} data-flx="soverix-applications.state.community">
					<GuildIcon
						id={guild.id}
						name={guild.name}
						icon={guild.icon}
						sizePx={48}
						className={styles.icon}
						data-flx="soverix-applications.state.icon"
					/>
					<div className={styles.communityText} data-flx="soverix-applications.state.community-text">
						<span className={styles.communityName} dir="auto" data-flx="soverix-applications.state.community-name">
							{guild.name}
						</span>
						<ApplicationStatus status={status} data-flx="soverix-applications.state.status" />
					</div>
				</div>
				<section className={onboardingStyles.step} data-flx="soverix-applications.state.about">
					<h2 className={onboardingStyles.title} data-flx="soverix-applications.state.title">
						{applicationText(`title_${status}`)}
					</h2>
					<p className={onboardingStyles.text} dir="auto" data-flx="soverix-applications.state.text">
						{reason
							? applicationText('reason', {reason})
							: applicationText(`about_${status}`, {date: getFormattedShortDate(until)})}
					</p>
					{isWaiting && (
						<p className={onboardingStyles.muted} data-flx="soverix-applications.state.reapply-at">
							{applicationText('reapplyAt', {date: getFormattedDateTime(reapplyAt)})}
						</p>
					)}
					{paused && reapplyAt !== null && (
						<p className={onboardingStyles.muted} data-flx="soverix-applications.state.paused">
							{applicationText(`paused_${paused}`)}
						</p>
					)}
				</section>
				{answers && (
					<section className={styles.box} data-flx="soverix-applications.state.answers-box">
						<h3 className={styles.boxTitle} data-flx="soverix-applications.state.answers-title">
							{applicationText('yourAnswers')}
						</h3>
						<span className={styles.meta} data-flx="soverix-applications.state.sent-at">
							{applicationText('sentAt', {date: getFormattedDateTime(createdAt)})}
						</span>
						<AnswerList answers={answers} none="noOwnAnswer" data-flx="soverix-applications.state.answers" />
					</section>
				)}
				{error && (
					<div className={automationStyles.error} role="alert" data-flx="soverix-applications.state.error">
						{error}
					</div>
				)}
				<div className={onboardingStyles.actions} data-flx="soverix-applications.state.actions">
					{status === 'approved' && (
						<Button fitContent onClick={() => void join()} submitting={busy} data-flx="soverix-applications.state.join">
							{applicationText('join')}
						</Button>
					)}
					{reapplyAt !== null && !isWaiting && !paused && onReapply && (
						<Button fitContent onClick={onReapply} data-flx="soverix-applications.state.reapply">
							{applicationText('reapply')}
						</Button>
					)}
					{(status === 'open' || status === 'approved') && (
						<Button
							variant="secondary"
							fitContent
							onClick={withdraw}
							disabled={busy}
							data-flx="soverix-applications.state.withdraw"
						>
							{applicationText('withdraw')}
						</Button>
					)}
				</div>
			</div>
		</div>
	);
});

const Notice: React.FC<{title?: string; text?: string; error?: boolean; children?: React.ReactNode}> = ({
	title,
	text,
	error,
	children,
}) => (
	<div className={onboardingStyles.center} data-flx="soverix-applications.notice.root">
		{title && (
			<h2 className={onboardingStyles.title} dir="auto" data-flx="soverix-applications.notice.title">
				{title}
			</h2>
		)}
		{text && (
			<p
				className={error ? automationStyles.error : onboardingStyles.muted}
				role={error ? 'alert' : undefined}
				data-flx="soverix-applications.notice.text"
			>
				{text}
			</p>
		)}
		{children}
	</div>
);

const ApplicationModal: React.FC<{target: ApplicationTarget}> = observer(({target}) => {
	useLingui();
	const [form, setForm] = useState<SoverixApplicationForm | null>(null);
	const [failure, setFailure] = useState<unknown>(null);
	const [reapplying, setReapplying] = useState(false);
	const load = useCallback(async () => {
		setFailure(null);
		try {
			const loaded = await ApplicationApi.form(target);
			setForm(loaded);
			Applications.setApplication(loaded.guild.id, loaded.application);
		} catch (error) {
			setForm(null);
			setFailure(error);
		}
	}, [target]);
	useEffect(() => void load(), [load]);
	const guildId = form?.guild.id ?? target.guildId;
	const community = guildId ? Guilds.getGuild(guildId) : null;
	const isMember = community != null && !community.visiting;
	const own = guildId ? Applications.get(guildId) : null;
	const name = form?.guild.name ?? own?.guild.name ?? community?.name;
	const title = applicationText('formTitle');
	let content: React.ReactNode;
	if (isMember) {
		content = (
			<Notice title={applicationText('memberTitle')} text={name} data-flx="soverix-applications.modal.member">
				<Button
					fitContent
					onClick={() => {
						close();
						NavigationCommands.selectGuild(guildId!);
					}}
					data-flx="soverix-applications.modal.open"
				>
					{applicationText('openCommunity')}
				</Button>
			</Notice>
		);
	} else if (own && !reapplying) {
		content = (
			<State
				// What a failed try has said does not belong to the next state.
				key={`${own.application_id}-${own.status}`}
				application={own}
				paused={form?.paused ?? null}
				onReapply={form ? () => setReapplying(true) : undefined}
				data-flx="soverix-applications.modal.state"
			/>
		);
	} else if (failure !== null) {
		const isGone = failureCode(failure) === Codes.FORM_UNAVAILABLE;
		content = (
			<Notice text={applicationErrorText(failure)} error={!isGone} data-flx="soverix-applications.modal.failed">
				<Button fitContent onClick={isGone ? close : () => void load()} data-flx="soverix-applications.modal.retry">
					{applicationText(isGone ? 'close' : 'retry')}
				</Button>
			</Notice>
		);
	} else if (!form) {
		content = (
			<Notice data-flx="soverix-applications.modal.loading">
				<Spinner aria-label={applicationText('loading')} data-flx="soverix-applications.modal.spinner" />
			</Notice>
		);
	} else if (form.paused) {
		content = (
			<Notice
				title={applicationText('pausedTitle')}
				text={applicationText(`paused_${form.paused}`)}
				data-flx="soverix-applications.modal.paused"
			>
				<Button fitContent onClick={close} data-flx="soverix-applications.modal.close">
					{applicationText('close')}
				</Button>
			</Notice>
		);
	} else {
		content = (
			<Form
				form={form}
				invite={target.invite}
				reload={load}
				onSent={(application) => {
					Applications.setApplication(form.guild.id, application);
					setReapplying(false);
				}}
				data-flx="soverix-applications.modal.form"
			/>
		);
	}
	return (
		<Modal.Root size="fullscreen" data-flx="soverix-applications.modal.root">
			<Modal.Header title={name ? `${title} · ${name}` : title} data-flx="soverix-applications.modal.header" />
			<div className={onboardingStyles.window} data-flx="soverix-applications.modal.window">
				{content}
			</div>
		</Modal.Root>
	);
});

export function openApplicationModal(target: ApplicationTarget): void {
	ModalCommands.pushWithKey(
		modal(() => <ApplicationModal target={target} data-flx="soverix-applications.open-application-modal.modal" />),
		MODAL_KEY,
	);
}
