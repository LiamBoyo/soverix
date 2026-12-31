// SPDX-License-Identifier: AGPL-3.0-or-later

import * as Modal from '@app/features/app/components/dialogs/Modal';
import Guilds from '@app/features/guild/state/Guilds';
import * as NavigationCommands from '@app/features/navigation/commands/NavigationCommands';
import {failureCode} from '@app/features/platform/utils/ResponseInspection';
import automationStyles from '@app/features/soverix_automation/Automation.module.css';
import styles from '@app/features/soverix_onboarding/Onboarding.module.css';
import {OnboardingApi, onboardingErrorText} from '@app/features/soverix_onboarding/OnboardingApi';
import {onboardingMenuLabel} from '@app/features/soverix_onboarding/OnboardingCommands';
import {onboardingText} from '@app/features/soverix_onboarding/OnboardingMessages';
import {OnboardingProgress, OnboardingStep} from '@app/features/soverix_onboarding/OnboardingStep';
import Onboardings from '@app/features/soverix_onboarding/Onboardings';
import {openNewMemberHome} from '@app/features/soverix_server_home/ServerHomeCommands';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {Spinner} from '@app/features/ui/components/Spinner';
import {SoverixOnboardingErrorCodes} from '@fluxer/constants/src/SoverixOnboardingConstants';
import type {
	SoverixOnboardingResponse,
	SoverixOnboardingState,
} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useId, useRef, useState} from 'react';

const MODAL_KEY = 'soverix-onboarding';
const close = () => ModalCommands.popWithKey(MODAL_KEY);

/** Goes on from the step the member was at. The rules cannot be passed over. */
function firstStep({sections, state}: SoverixOnboardingResponse): number {
	const saved = Math.max(
		sections.findIndex(({type}) => type === state?.step),
		0,
	);
	const rules = sections.findIndex(({type}) => type === 'rules');
	return state?.rules_pending && rules !== -1 ? Math.min(saved, rules) : saved;
}

async function leaveTo(guildId: string, channelId: string | null): Promise<void> {
	close();
	if (await openNewMemberHome(guildId, channelId)) return;
	if (channelId) NavigationCommands.selectChannel(guildId, channelId);
}

interface PartProps {
	guildId: string;
	view: SoverixOnboardingResponse;
	onState: (state: SoverixOnboardingState | null) => void;
}

const Steps: React.FC<PartProps & {reload: () => Promise<void>}> = observer(({guildId, view, onState, reload}) => {
	const {sections, state} = view;
	const [index, setIndex] = useState(() => firstStep(view));
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const titleRef = useRef<HTMLHeadingElement>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	const titleId = useId();
	// Fewer steps can come back after the rules changed.
	const current = Math.min(index, sections.length - 1);
	const section = sections[current]!;
	const isLast = current === sections.length - 1;
	const goOnLabel = isLast ? 'finish' : 'next';
	const mustAccept = section.type === 'rules' && state?.rules_pending === true;
	const show = (next: number) => {
		setIndex(next);
		setError(null);
		scrollRef.current?.scrollTo({top: 0});
		requestAnimationFrame(() => titleRef.current?.focus());
		// Losing it only means that the member goes on from an earlier step.
		void OnboardingApi.saveProgress(guildId, {step: sections[next]!.type}).then(onState, () => {});
	};
	const run = async (action: () => Promise<void>) => {
		setBusy(true);
		setError(null);
		try {
			await action();
		} catch (failure) {
			setError(onboardingErrorText(failure));
			if (failureCode(failure) === SoverixOnboardingErrorCodes.RULES_CHANGED) await reload();
		} finally {
			setBusy(false);
		}
	};
	const finish = async () => {
		const channelId = state?.channel_id ?? null;
		Onboardings.setState(guildId, await OnboardingApi.finish(guildId));
		await leaveTo(guildId, channelId);
	};
	const goOn = () =>
		run(async () => {
			if (mustAccept) onState(await OnboardingApi.accept(guildId, view.rules_version));
			if (isLast) await finish();
			else show(current + 1);
		});
	return (
		<>
			<div ref={scrollRef} className={styles.scroller} data-flx="soverix-onboarding.steps.scroller">
				<div className={styles.inner} data-flx="soverix-onboarding.steps.inner">
					<OnboardingProgress index={current} count={sections.length} data-flx="soverix-onboarding.steps.progress" />
					<OnboardingStep
						key={section.type}
						guildId={guildId}
						section={section}
						image={view.image}
						state={state}
						onState={onState}
						titleId={titleId}
						titleRef={titleRef}
						data-flx="soverix-onboarding.steps.step"
					/>
				</div>
			</div>
			<footer className={styles.footer} data-flx="soverix-onboarding.steps.footer">
				{error && (
					<div className={automationStyles.error} role="alert" data-flx="soverix-onboarding.steps.error">
						{error}
					</div>
				)}
				<div className={styles.actions} data-flx="soverix-onboarding.steps.actions">
					{current > 0 && (
						<Button
							variant="secondary"
							fitContent
							onClick={() => show(current - 1)}
							disabled={busy}
							data-flx="soverix-onboarding.steps.back"
						>
							{onboardingText('back')}
						</Button>
					)}
					<span className={styles.spacer} data-flx="soverix-onboarding.steps.spacer" />
					{state?.rules_pending
						? mustAccept && (
								<Button
									variant="secondary"
									fitContent
									onClick={close}
									disabled={busy}
									data-flx="soverix-onboarding.steps.later"
								>
									{onboardingText('later')}
								</Button>
							)
						: !isLast && (
								<Button
									variant="secondary"
									fitContent
									onClick={() => void run(finish)}
									disabled={busy}
									data-flx="soverix-onboarding.steps.skip"
								>
									{onboardingText('skip')}
								</Button>
							)}
					<Button fitContent onClick={() => void goOn()} submitting={busy} data-flx="soverix-onboarding.steps.next">
						{onboardingText(mustAccept ? 'accept' : goOnLabel)}
					</Button>
				</div>
			</footer>
		</>
	);
});

/** The rules and the roles later on, for every member. */
const Review: React.FC<PartProps> = observer(({guildId, view, onState}) => {
	const id = useId();
	return (
		<div className={styles.scroller} data-flx="soverix-onboarding.review.scroller">
			<div className={styles.inner} data-flx="soverix-onboarding.review.inner">
				{view.sections
					.filter(({type}) => type === 'rules' || type === 'roles')
					.map((section) => (
						<OnboardingStep
							key={section.type}
							guildId={guildId}
							section={section}
							image={null}
							state={view.state}
							onState={onState}
							titleId={`${id}-${section.type}`}
							data-flx="soverix-onboarding.review.step"
						/>
					))}
			</div>
		</div>
	);
});

const OnboardingModal: React.FC<{guildId: string}> = observer(({guildId}) => {
	useLingui();
	const [view, setView] = useState<SoverixOnboardingResponse | null>(null);
	const [error, setError] = useState<string | null>(null);
	const load = useCallback(async () => {
		setError(null);
		try {
			const loaded = await OnboardingApi.view(guildId);
			setView(loaded);
			Onboardings.setState(guildId, loaded.state);
		} catch (failure) {
			setError(onboardingErrorText(failure));
		}
	}, [guildId]);
	useEffect(() => void load(), [load]);
	const onState = useCallback(
		(state: SoverixOnboardingState | null) => {
			setView((current) => current && {...current, state});
			Onboardings.setState(guildId, state);
		},
		[guildId],
	);
	// Another device can finish it meanwhile. The window stays as it was opened.
	const [stepwise, setStepwise] = useState<boolean | null>(null);
	if (view && stepwise === null) setStepwise(view.state?.finished === false);
	const empty = view && (!view.enabled || view.sections.length === 0);
	const name = Guilds.getGuild(guildId)?.name ?? '';
	const title =
		stepwise === false ? (onboardingMenuLabel(guildId) ?? onboardingText('title')) : onboardingText('title');
	return (
		<Modal.Root size="fullscreen" data-flx="soverix-onboarding.onboarding-modal.root">
			<Modal.Header title={name ? `${title} · ${name}` : title} data-flx="soverix-onboarding.onboarding-modal.header" />
			<div className={styles.window} data-flx="soverix-onboarding.onboarding-modal.window">
				{error && (
					<div className={styles.center} data-flx="soverix-onboarding.onboarding-modal.failed">
						<div className={automationStyles.error} role="alert" data-flx="soverix-onboarding.onboarding-modal.error">
							{error}
						</div>
						<Button fitContent onClick={() => void load()} data-flx="soverix-onboarding.onboarding-modal.retry">
							{onboardingText('retry')}
						</Button>
					</div>
				)}
				{!error && !view && (
					<div className={styles.center} data-flx="soverix-onboarding.onboarding-modal.loading">
						<Spinner aria-label={onboardingText('loading')} data-flx="soverix-onboarding.onboarding-modal.spinner" />
					</div>
				)}
				{!error && empty && (
					<div className={styles.center} data-flx="soverix-onboarding.onboarding-modal.gone">
						<h2 className={styles.title} data-flx="soverix-onboarding.onboarding-modal.gone-title">
							{onboardingText('goneTitle')}
						</h2>
						<p className={styles.muted} data-flx="soverix-onboarding.onboarding-modal.gone-text">
							{onboardingText('goneText')}
						</p>
						<Button fitContent onClick={close} data-flx="soverix-onboarding.onboarding-modal.close">
							{onboardingText('close')}
						</Button>
					</div>
				)}
				{view && !empty && !error && stepwise && (
					<Steps
						guildId={guildId}
						view={view}
						onState={onState}
						reload={load}
						data-flx="soverix-onboarding.onboarding-modal.steps"
					/>
				)}
				{view && !empty && !error && stepwise === false && (
					<Review
						guildId={guildId}
						view={view}
						onState={onState}
						data-flx="soverix-onboarding.onboarding-modal.review"
					/>
				)}
			</div>
		</Modal.Root>
	);
});

export function openOnboardingModal(guildId: string): void {
	ModalCommands.pushWithKey(
		modal(() => <OnboardingModal guildId={guildId} data-flx="soverix-onboarding.open-onboarding-modal.modal" />),
		MODAL_KEY,
	);
}
