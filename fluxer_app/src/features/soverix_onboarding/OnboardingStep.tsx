// SPDX-License-Identifier: AGPL-3.0-or-later

import Accessibility from '@app/features/accessibility/state/Accessibility';
import {useShouldAnimate} from '@app/features/app/hooks/useShouldAnimate';
import Channels from '@app/features/channel/state/Channels';
import {SafeMarkdown} from '@app/features/messaging/components/markdown';
import {MarkdownContext} from '@app/features/messaging/components/markdown/renderers/RendererTypes';
import styles from '@app/features/soverix_onboarding/Onboarding.module.css';
import {onboardingText} from '@app/features/soverix_onboarding/OnboardingMessages';
import {OnboardingRoles} from '@app/features/soverix_onboarding/OnboardingRoles';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import markupStyles from '@app/features/theme/styles/Markup.module.css';
import * as AvatarUtils from '@app/features/user/utils/AvatarUtils';
import type {
	SoverixOnboardingImage,
	SoverixOnboardingSection,
	SoverixOnboardingState,
} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';
import {CheckCircleIcon, HashIcon} from '@phosphor-icons/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';

/** The content is never wider than this (.inner). */
const IMAGE_CSS_WIDTH = 704;

const Markdown: React.FC<{guildId: string; text: string}> = ({guildId, text}) => (
	<div className={clsx(markupStyles.markup, styles.text)} dir="auto" data-flx="soverix-onboarding.markdown.text">
		<SafeMarkdown
			content={text}
			options={{context: MarkdownContext.STANDARD_WITHOUT_JUMBO, guildId}}
			data-flx="soverix-onboarding.markdown.content"
		/>
	</div>
);

const IntroImage: React.FC<{image: SoverixOnboardingImage}> = observer(({image: {id, hash}}) => {
	const animate = useShouldAnimate({kind: 'banner', isAnimated: hash.startsWith('a_'), isHovering: true});
	const url = AvatarUtils.getGuildBannerURL(
		{id, banner: hash},
		animate && !Accessibility.useReducedMotion,
		IMAGE_CSS_WIDTH,
	);
	return url && <img className={styles.image} src={url} alt="" data-flx="soverix-onboarding.intro-image.image" />;
});

interface OnboardingStepProps {
	guildId: string;
	section: SoverixOnboardingSection;
	image: SoverixOnboardingImage | null;
	/** null: a member from before the onboarding, or the preview. */
	state: SoverixOnboardingState | null;
	/** Missing in the preview. */
	onState?: (state: SoverixOnboardingState | null) => void;
	titleId: string;
	/** Gets the focus when the step changes. */
	titleRef?: React.Ref<HTMLHeadingElement>;
}

export const OnboardingStep: React.FC<OnboardingStepProps> = observer(
	({guildId, section, image, state, onState, titleId, titleRef}) => {
		const {type} = section;
		const rules = section.rules ?? [];
		return (
			<section className={styles.step} aria-labelledby={titleId} data-flx="soverix-onboarding.onboarding-step.step">
				{type === 'intro' && image && <IntroImage image={image} data-flx="soverix-onboarding.onboarding-step.image" />}
				<h2
					id={titleId}
					ref={titleRef}
					tabIndex={-1}
					className={styles.title}
					dir="auto"
					data-flx="soverix-onboarding.onboarding-step.title"
				>
					{(type === 'intro' && section.title) || onboardingText(`step_${type}`)}
				</h2>
				{type === 'intro' && section.text && (
					<Markdown guildId={guildId} text={section.text} data-flx="soverix-onboarding.onboarding-step.text" />
				)}
				{type === 'rules' && (
					<>
						{state?.rules_accepted_at ? (
							<p className={styles.accepted} data-flx="soverix-onboarding.onboarding-step.accepted">
								<CheckCircleIcon
									size={remFromPx(18)}
									weight="fill"
									aria-hidden
									data-flx="soverix-onboarding.onboarding-step.accepted-icon"
								/>
								{onboardingText('rulesAccepted')}
							</p>
						) : (
							(!onState || state?.rules_pending) && (
								<p className={styles.muted} data-flx="soverix-onboarding.onboarding-step.rules-note">
									{onboardingText('rulesNote')}
								</p>
							)
						)}
						{rules.length === 0 && (
							<p className={styles.muted} data-flx="soverix-onboarding.onboarding-step.rules-none">
								{onboardingText('rulesNone')}
							</p>
						)}
						<ol className={styles.rules} data-flx="soverix-onboarding.onboarding-step.rules">
							{rules.map(({title, text}, index) => (
								<li key={index} className={styles.rule} data-flx="soverix-onboarding.onboarding-step.rule">
									<span className={styles.ruleNumber} aria-hidden data-flx="soverix-onboarding.onboarding-step.number">
										{index + 1}
									</span>
									<div className={styles.ruleBody} data-flx="soverix-onboarding.onboarding-step.rule-body">
										<h3
											className={styles.ruleTitle}
											dir="auto"
											data-flx="soverix-onboarding.onboarding-step.rule-title"
										>
											{title}
										</h3>
										{text && (
											<Markdown guildId={guildId} text={text} data-flx="soverix-onboarding.onboarding-step.rule-text" />
										)}
									</div>
								</li>
							))}
						</ol>
					</>
				)}
				{type === 'roles' && (
					<>
						{(!onState || state?.finished === false) && (
							<p className={styles.muted} data-flx="soverix-onboarding.onboarding-step.roles-note">
								{onboardingText('rolesNote')}
							</p>
						)}
						<OnboardingRoles
							guildId={guildId}
							sectionIds={section.role_section_ids ?? null}
							waitingIds={state?.waiting_role_ids}
							onState={onState}
							data-flx="soverix-onboarding.onboarding-step.roles"
						/>
					</>
				)}
				{type === 'channels' && (
					<>
						<p className={styles.muted} data-flx="soverix-onboarding.onboarding-step.channels-note">
							{onboardingText('channelsNote')}
						</p>
						<ul className={styles.channels} data-flx="soverix-onboarding.onboarding-step.channels">
							{(section.channels ?? []).map(({channel_id: id, text}) => (
								<li key={id} className={styles.channel} data-flx="soverix-onboarding.onboarding-step.channel">
									<HashIcon
										size={remFromPx(20)}
										aria-hidden
										className={styles.channelIcon}
										data-flx="soverix-onboarding.onboarding-step.channel-icon"
									/>
									<div className={styles.ruleBody} data-flx="soverix-onboarding.onboarding-step.channel-body">
										<span
											className={styles.channelName}
											dir="auto"
											data-flx="soverix-onboarding.onboarding-step.channel-name"
										>
											{Channels.getChannel(id)?.name ?? onboardingText('channelUnknown')}
										</span>
										{text && (
											<span
												className={styles.channelText}
												dir="auto"
												data-flx="soverix-onboarding.onboarding-step.channel-text"
											>
												{text}
											</span>
										)}
									</div>
								</li>
							))}
						</ul>
					</>
				)}
			</section>
		);
	},
);

/** Where the member is. Screen readers get it as a sentence. */
export const OnboardingProgress: React.FC<{index: number; count: number}> = observer(({index, count}) => (
	<div className={styles.progress} data-flx="soverix-onboarding.onboarding-progress.root">
		<span className={styles.progressText} data-flx="soverix-onboarding.onboarding-progress.text">
			{onboardingText('progress', {step: index + 1, count})}
		</span>
		<div className={styles.progressBar} aria-hidden data-flx="soverix-onboarding.onboarding-progress.bar">
			{Array.from({length: count}, (_, step) => (
				<span
					key={step}
					className={clsx(styles.progressPart, step <= index && styles.progressDone)}
					data-flx="soverix-onboarding.onboarding-progress.part"
				/>
			))}
		</div>
	</div>
));
