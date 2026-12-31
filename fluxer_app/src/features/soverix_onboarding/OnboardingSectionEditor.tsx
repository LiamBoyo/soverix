// SPDX-License-Identifier: AGPL-3.0-or-later

import {renderChannelOption} from '@app/features/channel/components/ChannelOptionLabel';
import {
	formatSectionHeading,
	getSectionName,
} from '@app/features/guild/components/self_assignable_roles/SelfAssignableSectionName';
import type {Guild} from '@app/features/guild/models/Guild';
import automationStyles from '@app/features/soverix_automation/Automation.module.css';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {type LinkableChannel, toStoredText} from '@app/features/soverix_automation/AutomationText';
import styles from '@app/features/soverix_onboarding/Onboarding.module.css';
import {
	type ChannelDraft,
	moveItem,
	newChannel,
	newRule,
	type RuleDraft,
	type SectionDraft,
} from '@app/features/soverix_onboarding/OnboardingDraft';
import {onboardingText} from '@app/features/soverix_onboarding/OnboardingMessages';
import homeStyles from '@app/features/soverix_server_home/ServerHome.module.css';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Button} from '@app/features/ui/button/Button';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Input, Textarea} from '@app/features/ui/components/form/FormInput';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {
	SOVERIX_ONBOARDING_CHANNEL_TEXT_MAX_LENGTH,
	SOVERIX_ONBOARDING_INTRO_MAX_LENGTH,
	SOVERIX_ONBOARDING_MAX_CHANNELS,
	SOVERIX_ONBOARDING_MAX_RULES,
	SOVERIX_ONBOARDING_RULE_TEXT_MAX_LENGTH,
	SOVERIX_ONBOARDING_RULE_TITLE_MAX_LENGTH,
	SOVERIX_ONBOARDING_TITLE_MAX_LENGTH,
} from '@fluxer/constants/src/SoverixOnboardingConstants';
import {i18n} from '@lingui/core';
import {useLingui} from '@lingui/react';
import {CaretDownIcon, CaretUpIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

interface MoveButtonsProps {
	name: string;
	index: number;
	count: number;
	disabled: boolean;
	onMove: (step: -1 | 1) => void;
}

const MoveButtons: React.FC<MoveButtonsProps> = observer(({name, index, count, disabled, onMove}) => (
	<div className={homeStyles.blockMoves} data-flx="soverix-onboarding.move-buttons.moves">
		<Button
			variant="secondary"
			small
			square
			icon={<CaretUpIcon size={remFromPx(16)} data-flx="soverix-onboarding.move-buttons.up-icon" />}
			aria-label={`${onboardingText('moveUp')}: ${name}`}
			onClick={() => onMove(-1)}
			disabled={disabled || index === 0}
			data-flx="soverix-onboarding.move-buttons.up"
		/>
		<Button
			variant="secondary"
			small
			square
			icon={<CaretDownIcon size={remFromPx(16)} data-flx="soverix-onboarding.move-buttons.down-icon" />}
			aria-label={`${onboardingText('moveDown')}: ${name}`}
			onClick={() => onMove(1)}
			disabled={disabled || index === count - 1}
			data-flx="soverix-onboarding.move-buttons.down"
		/>
	</div>
));

export interface ItemCardProps extends MoveButtonsProps {
	onRemove: () => void;
	children: React.ReactNode;
}

export const ItemCard: React.FC<ItemCardProps> = observer(({onRemove, children, ...moves}) => (
	<li className={styles.itemCard} data-flx="soverix-onboarding.item-card.card">
		<div className={styles.itemHeader} data-flx="soverix-onboarding.item-card.header">
			<span className={styles.itemName} data-flx="soverix-onboarding.item-card.name">
				{moves.name}
			</span>
			<MoveButtons {...moves} data-flx="soverix-onboarding.item-card.moves" />
			<Button
				variant="secondary"
				small
				fitContent
				aria-label={`${onboardingText('remove')}: ${moves.name}`}
				onClick={onRemove}
				disabled={moves.disabled}
				data-flx="soverix-onboarding.item-card.remove"
			>
				{onboardingText('remove')}
			</Button>
		</div>
		{children}
	</li>
));

interface OnboardingSectionEditorProps {
	guild: Guild;
	section: SectionDraft;
	/** Channels that the texts and the tour can lead to. */
	channels: ReadonlyArray<LinkableChannel>;
	/** About the saved settings. */
	warnings: ReadonlyArray<string>;
	index: number;
	count: number;
	showProblems: boolean;
	disabled: boolean;
	onChange: (patch: Partial<SectionDraft>) => void;
	onMove: (step: -1 | 1) => void;
	/** The picture of the introduction. */
	children?: React.ReactNode;
}

export const OnboardingSectionEditor: React.FC<OnboardingSectionEditorProps> = observer(
	({guild, section, channels, warnings, index, count, showProblems, disabled, onChange, onMove, children}) => {
		useLingui();
		const {type, enabled, rules, roleSectionIds, channels: tour} = section;
		const name = onboardingText(`section_${type}`);
		const linkError = (text: string) => {
			const {unknown} = toStoredText(text, channels);
			return unknown ? `${automationText('errorUnknownChannel')} ${unknown}` : undefined;
		};
		const changeRule = (key: string, patch: Partial<RuleDraft>) =>
			onChange({rules: rules.map((rule) => (rule.key === key ? {...rule, ...patch} : rule))});
		const changeChannel = (key: string, patch: Partial<ChannelDraft>) =>
			onChange({channels: tour.map((channel) => (channel.key === key ? {...channel, ...patch} : channel))});
		const roleSections = guild.selfAssignableRoleSections.filter(({roles}) => roles.length > 0);
		return (
			<li className={homeStyles.blockCard} data-flx="soverix-onboarding.onboarding-section-editor.card">
				<div className={homeStyles.blockRow} data-flx="soverix-onboarding.onboarding-section-editor.row">
					<MoveButtons
						name={name}
						index={index}
						count={count}
						disabled={disabled}
						onMove={onMove}
						data-flx="soverix-onboarding.onboarding-section-editor.moves"
					/>
					<div className={homeStyles.blockSwitch} data-flx="soverix-onboarding.onboarding-section-editor.switch-cell">
						<Switch
							label={name}
							description={onboardingText(`section_${type}_hint`)}
							value={enabled}
							onChange={(on) =>
								onChange({enabled: on, ...(on && type === 'rules' && rules.length === 0 && {rules: [newRule()]})})
							}
							disabled={disabled}
							data-flx="soverix-onboarding.onboarding-section-editor.enable"
						/>
					</div>
				</div>
				{enabled &&
					warnings.map((warning) => (
						<div
							key={warning}
							className={automationStyles.notice}
							role="status"
							data-flx="soverix-onboarding.onboarding-section-editor.warning"
						>
							{warning}
						</div>
					))}
				{enabled && children}
				{enabled && type === 'intro' && (
					<>
						<Input
							label={onboardingText('introTitle')}
							value={section.title}
							maxLength={SOVERIX_ONBOARDING_TITLE_MAX_LENGTH}
							placeholder={onboardingText('step_intro')}
							onChange={(event) => onChange({title: event.target.value})}
							disabled={disabled}
							data-flx="soverix-onboarding.onboarding-section-editor.title"
						/>
						<Textarea
							label={onboardingText('introText')}
							value={section.text}
							onChange={(event) => onChange({text: event.target.value})}
							maxLength={SOVERIX_ONBOARDING_INTRO_MAX_LENGTH}
							showCharacterCount
							minRows={4}
							error={linkError(section.text)}
							footer={
								<div className={styles.muted} data-flx="soverix-onboarding.onboarding-section-editor.text-hint">
									{onboardingText('textHint')}
								</div>
							}
							disabled={disabled}
							data-flx="soverix-onboarding.onboarding-section-editor.text"
						/>
					</>
				)}
				{enabled && type === 'rules' && (
					<>
						<p className={styles.muted} data-flx="soverix-onboarding.onboarding-section-editor.version-note">
							{onboardingText('rulesVersionNote')} {onboardingText('textHint')}
						</p>
						<ol className={homeStyles.plainList} data-flx="soverix-onboarding.onboarding-section-editor.rules">
							{rules.map((rule, position) => (
								<ItemCard
									key={rule.key}
									name={onboardingText('rule', {number: position + 1})}
									index={position}
									count={rules.length}
									disabled={disabled}
									onMove={(step) => onChange({rules: moveItem(rules, position, step)})}
									onRemove={() => onChange({rules: rules.filter(({key}) => key !== rule.key)})}
									data-flx="soverix-onboarding.onboarding-section-editor.rule"
								>
									<Input
										label={onboardingText('ruleTitle')}
										value={rule.title}
										maxLength={SOVERIX_ONBOARDING_RULE_TITLE_MAX_LENGTH}
										onChange={(event) => changeRule(rule.key, {title: event.target.value})}
										error={showProblems && rule.title.trim() === '' ? onboardingText('ruleTitleMissing') : undefined}
										disabled={disabled}
										data-flx="soverix-onboarding.onboarding-section-editor.rule-title"
									/>
									<Textarea
										label={onboardingText('ruleText')}
										value={rule.text}
										onChange={(event) => changeRule(rule.key, {text: event.target.value})}
										maxLength={SOVERIX_ONBOARDING_RULE_TEXT_MAX_LENGTH}
										showCharacterCount
										minRows={2}
										error={linkError(rule.text)}
										disabled={disabled}
										data-flx="soverix-onboarding.onboarding-section-editor.rule-text"
									/>
								</ItemCard>
							))}
						</ol>
						<Button
							variant="secondary"
							small
							fitContent
							onClick={() => onChange({rules: [...rules, newRule()]})}
							disabled={disabled || rules.length >= SOVERIX_ONBOARDING_MAX_RULES}
							data-flx="soverix-onboarding.onboarding-section-editor.add-rule"
						>
							{onboardingText('ruleAdd')}
						</Button>
					</>
				)}
				{enabled && type === 'roles' && (
					<>
						<p className={styles.muted} data-flx="soverix-onboarding.onboarding-section-editor.roles-note">
							{onboardingText('rolesEdit')}
						</p>
						<Switch
							label={onboardingText('rolesAll')}
							description={onboardingText('rolesAllHint')}
							value={roleSectionIds === null}
							onChange={(all) => onChange({roleSectionIds: all ? null : roleSections.map(({id}) => id)})}
							disabled={disabled}
							data-flx="soverix-onboarding.onboarding-section-editor.roles-all"
						/>
						{roleSectionIds !== null && (
							<div
								className={styles.itemCard}
								role="group"
								aria-label={onboardingText('rolesChoose')}
								data-flx="soverix-onboarding.onboarding-section-editor.role-sections"
							>
								<span className={styles.itemName} data-flx="soverix-onboarding.onboarding-section-editor.roles-legend">
									{onboardingText('rolesChoose')}
								</span>
								{roleSections.map(({id, content, roles}) => (
									<Switch
										key={id}
										label={formatSectionHeading(
											i18n,
											guild.selfAssignableRoleSections.findIndex((other) => other.id === id) + 1,
											getSectionName(i18n, guild, content),
										)}
										description={roles.flatMap((role) => guild.roles[role.id]?.name ?? []).join(', ')}
										value={roleSectionIds.includes(id)}
										onChange={(on) =>
											onChange({
												roleSectionIds: on ? [...roleSectionIds, id] : roleSectionIds.filter((other) => other !== id),
											})
										}
										disabled={disabled}
										data-flx="soverix-onboarding.onboarding-section-editor.role-section"
									/>
								))}
							</div>
						)}
					</>
				)}
				{enabled && type === 'channels' && (
					<>
						{tour.length > 0 && (
							<ol className={homeStyles.plainList} data-flx="soverix-onboarding.onboarding-section-editor.channels">
								{tour.map((item, position) => {
									const taken = new Set(
										tour.flatMap(({key, channelId}) => (key === item.key ? [] : (channelId ?? []))),
									);
									const options = channels
										.filter(({id}) => !taken.has(id))
										.map(({id, name: label}) => ({value: id as string | null, label}));
									// A channel that is gone stays visible, so it can be replaced.
									if (item.channelId !== null && !channels.some(({id}) => id === item.channelId)) {
										options.push({value: item.channelId, label: onboardingText('channelUnknown')});
									}
									return (
										<ItemCard
											key={item.key}
											name={`${onboardingText('channel')} ${position + 1}`}
											index={position}
											count={tour.length}
											disabled={disabled}
											onMove={(step) => onChange({channels: moveItem(tour, position, step)})}
											onRemove={() => onChange({channels: tour.filter(({key}) => key !== item.key)})}
											data-flx="soverix-onboarding.onboarding-section-editor.channel"
										>
											<Combobox<string | null>
												label={onboardingText('channel')}
												value={item.channelId}
												options={options}
												onChange={(channelId) => changeChannel(item.key, {channelId})}
												placeholder={onboardingText('channelChoose')}
												renderOption={renderChannelOption}
												error={showProblems && item.channelId === null ? onboardingText('channelMissing') : undefined}
												disabled={disabled}
												data-flx="soverix-onboarding.onboarding-section-editor.channel-id"
											/>
											<Input
												label={onboardingText('channelText')}
												value={item.text}
												maxLength={SOVERIX_ONBOARDING_CHANNEL_TEXT_MAX_LENGTH}
												onChange={(event) => changeChannel(item.key, {text: event.target.value})}
												disabled={disabled}
												data-flx="soverix-onboarding.onboarding-section-editor.channel-text"
											/>
										</ItemCard>
									);
								})}
							</ol>
						)}
						<Button
							variant="secondary"
							small
							fitContent
							onClick={() => onChange({channels: [...tour, newChannel()]})}
							disabled={disabled || tour.length >= SOVERIX_ONBOARDING_MAX_CHANNELS}
							data-flx="soverix-onboarding.onboarding-section-editor.add-channel"
						>
							{onboardingText('channelAdd')}
						</Button>
					</>
				)}
			</li>
		);
	},
);
