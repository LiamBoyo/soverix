// SPDX-License-Identifier: AGPL-3.0-or-later

import type {LinkableChannel} from '@app/features/soverix_automation/AutomationText';
import styles from '@app/features/soverix_onboarding/Onboarding.module.css';
import {type OnboardingDraft, toStoredSection} from '@app/features/soverix_onboarding/OnboardingDraft';
import {onboardingText} from '@app/features/soverix_onboarding/OnboardingMessages';
import {OnboardingProgress, OnboardingStep} from '@app/features/soverix_onboarding/OnboardingStep';
import homeStyles from '@app/features/soverix_server_home/ServerHome.module.css';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import type {SoverixOnboardingSectionType} from '@fluxer/constants/src/SoverixOnboardingConstants';
import type {
	SoverixOnboardingImage,
	SoverixOnboardingSection,
} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';
import {useLingui} from '@lingui/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useId, useState} from 'react';

type PreviewSize = 'desktop' | 'phone';

/** Whether a member would get to see the step. The API leaves the others out. */
function hasContent(section: SoverixOnboardingSection, image: SoverixOnboardingImage | null): boolean {
	if (section.type === 'intro') return Boolean(section.title || section.text || image);
	if (section.type === 'rules') return section.rules!.some(({title}) => title !== '');
	return section.type === 'roles' || section.channels!.length > 0;
}

interface OnboardingPreviewProps {
	guildId: string;
	draft: OnboardingDraft;
	channels: ReadonlyArray<LinkableChannel>;
	image: SoverixOnboardingImage | null;
}

/** The unsaved steps, one at a time. Nothing in them can be used, screen readers skip them. */
export const OnboardingPreview: React.FC<OnboardingPreviewProps> = observer(({guildId, draft, channels, image}) => {
	useLingui();
	const titleId = useId();
	const [size, setSize] = useState<PreviewSize>('desktop');
	const [type, setType] = useState<SoverixOnboardingSectionType | null>(null);
	const sections = draft.sections.filter(({enabled}) => enabled).map((section) => toStoredSection(section, channels));
	const index = Math.max(
		sections.findIndex((section) => section.type === type),
		0,
	);
	const section = sections[index];
	return (
		<>
			<div data-flx="soverix-onboarding.onboarding-preview.header">
				<h2 className={homeStyles.sectionTitlePlain} data-flx="soverix-onboarding.onboarding-preview.title">
					{onboardingText('preview')}
				</h2>
				<p className={styles.muted} data-flx="soverix-onboarding.onboarding-preview.note">
					{onboardingText(section ? 'previewNote' : 'previewEmpty')}
				</p>
			</div>
			{section && (
				<>
					<div className={styles.previewBar} data-flx="soverix-onboarding.onboarding-preview.bar">
						<div className={styles.previewField} data-flx="soverix-onboarding.onboarding-preview.step-field">
							<Combobox<SoverixOnboardingSectionType>
								label={onboardingText('previewStep')}
								value={section.type}
								options={sections.map((other) => ({
									value: other.type,
									label: onboardingText(`section_${other.type}`),
								}))}
								onChange={setType}
								isSearchable={false}
								data-flx="soverix-onboarding.onboarding-preview.step"
							/>
						</div>
						<div className={styles.previewField} data-flx="soverix-onboarding.onboarding-preview.size-field">
							<Combobox<PreviewSize>
								label={onboardingText('previewSize')}
								value={size}
								options={[
									{value: 'desktop', label: onboardingText('previewDesktop')},
									{value: 'phone', label: onboardingText('previewPhone')},
								]}
								onChange={setSize}
								isSearchable={false}
								data-flx="soverix-onboarding.onboarding-preview.size"
							/>
						</div>
					</div>
					<div
						className={clsx(styles.preview, size === 'phone' && styles.previewPhone)}
						inert
						data-flx="soverix-onboarding.onboarding-preview.preview"
					>
						<div className={styles.inner} data-flx="soverix-onboarding.onboarding-preview.inner">
							<OnboardingProgress
								index={index}
								count={sections.length}
								data-flx="soverix-onboarding.onboarding-preview.progress"
							/>
							{hasContent(section, image) ? (
								<OnboardingStep
									key={section.type}
									guildId={guildId}
									section={section}
									image={image}
									state={null}
									titleId={titleId}
									data-flx="soverix-onboarding.onboarding-preview.view"
								/>
							) : (
								<p className={styles.muted} data-flx="soverix-onboarding.onboarding-preview.nothing">
									{onboardingText('previewNothing')}
								</p>
							)}
						</div>
					</div>
				</>
			)}
		</>
	);
});
