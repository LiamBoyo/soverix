// SPDX-License-Identifier: AGPL-3.0-or-later

import {renderChannelOption} from '@app/features/channel/components/ChannelOptionLabel';
import styles from '@app/features/soverix_automation/Automation.module.css';
import {type AutomationTextKey, automationText} from '@app/features/soverix_automation/AutomationMessages';
import {AutomationPreview} from '@app/features/soverix_automation/AutomationPreview';
import {channelLinkText, type LinkableChannel, toStoredText} from '@app/features/soverix_automation/AutomationText';
import {Button} from '@app/features/ui/button/Button';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Textarea} from '@app/features/ui/components/form/FormInput';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {Tooltip} from '@app/features/ui/tooltip/Tooltip';
import {
	SOVERIX_AUTOMATION_PLACEHOLDERS,
	SOVERIX_AUTOMATION_TEXT_MAX_LENGTH,
	type SoverixAutomationModule,
} from '@fluxer/constants/src/SoverixAutomationConstants';
import type {SoverixAutomationWarning} from '@fluxer/schema/src/domains/guild/SoverixAutomationSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useRef} from 'react';

export interface AutomationDraft {
	enabled: boolean;
	channelId: string | null;
	/** Editor text, with {#name} links. */
	text: string;
}

interface AutomationMessageEditorProps {
	guildId: string;
	module: SoverixAutomationModule;
	draft: AutomationDraft;
	defaultText: string;
	/** Channels that can hold the message. */
	targets: ReadonlyArray<LinkableChannel>;
	/** Channels the text can link to. */
	links: ReadonlyArray<LinkableChannel>;
	warnings: ReadonlyArray<SoverixAutomationWarning>;
	disabled: boolean;
	onChange: (patch: Partial<AutomationDraft>) => void;
	children?: React.ReactNode;
	/** Shown last, under the preview. */
	footer?: React.ReactNode;
}

const option = (channel: LinkableChannel) => ({value: channel.id as string | null, label: channel.name});

export const AutomationMessageEditor: React.FC<AutomationMessageEditorProps> = observer(
	({guildId, module, draft, defaultText, targets, links, warnings, disabled, onChange, children, footer}) => {
		useLingui();
		const textareaRef = useRef<HTMLTextAreaElement | null>(null);
		const stored = toStoredText(draft.text, links);
		const insert = (piece: string) => {
			const field = textareaRef.current;
			const start = field?.selectionStart ?? draft.text.length;
			const end = field?.selectionEnd ?? start;
			onChange({text: draft.text.slice(0, start) + piece + draft.text.slice(end)});
			requestAnimationFrame(() => {
				field?.focus();
				field?.setSelectionRange(start + piece.length, start + piece.length);
			});
		};
		const warningText = (warning: SoverixAutomationWarning) => {
			const text = automationText(`warn_${warning.code}` satisfies AutomationTextKey);
			const name = links.find((channel) => channel.id === warning.channel_id)?.name;
			return warning.code === 'link_hidden' && name ? `${text} #${name}` : text;
		};
		let error: string | null = null;
		if (stored.unknown) error = `${automationText('errorUnknownChannel')} ${stored.unknown}`;
		else if (stored.text.length > SOVERIX_AUTOMATION_TEXT_MAX_LENGTH) error = automationText('errorTooLong');
		return (
			<section className={styles.section} data-flx="soverix-automation.automation-message-editor.section">
				<div data-flx="soverix-automation.automation-message-editor.header">
					<h2 className={styles.title} data-flx="soverix-automation.automation-message-editor.title">
						{automationText(`${module}Title`)}
					</h2>
					<div className={styles.muted} data-flx="soverix-automation.automation-message-editor.description">
						{automationText(`${module}Description`)}
					</div>
				</div>
				<Switch
					label={automationText(`${module}Enable`)}
					value={draft.enabled}
					onChange={(enabled) => onChange(enabled && !draft.text ? {enabled, text: defaultText} : {enabled})}
					disabled={disabled}
					data-flx="soverix-automation.automation-message-editor.enable"
				/>
				{children}
				{warnings.map((warning) => (
					<div
						key={`${warning.code}:${warning.channel_id}`}
						className={styles.notice}
						role="status"
						data-flx="soverix-automation.automation-message-editor.warning"
					>
						{warningText(warning)}
					</div>
				))}
				<Combobox<string | null>
					label={automationText('channel')}
					value={draft.channelId}
					options={targets.map(option)}
					onChange={(channelId) => onChange({channelId})}
					placeholder={automationText('chooseChannel')}
					renderOption={renderChannelOption}
					disabled={disabled}
					data-flx="soverix-automation.automation-message-editor.channel"
				/>
				<Textarea
					ref={textareaRef}
					label={automationText('text')}
					value={draft.text}
					onChange={(event) => onChange({text: event.target.value})}
					maxLength={SOVERIX_AUTOMATION_TEXT_MAX_LENGTH}
					showCharacterCount
					minRows={3}
					error={error}
					disabled={disabled}
					data-flx="soverix-automation.automation-message-editor.text"
				/>
				<div className={styles.row} data-flx="soverix-automation.automation-message-editor.placeholders">
					<span className={styles.muted} data-flx="soverix-automation.automation-message-editor.insert-label">
						{automationText('insert')}
					</span>
					{SOVERIX_AUTOMATION_PLACEHOLDERS.map((placeholder) => (
						<Tooltip
							key={placeholder}
							text={automationText(`insert_${placeholder}`)}
							data-flx="soverix-automation.automation-message-editor.placeholder-tooltip"
						>
							<Button
								variant="secondary"
								small
								fitContent
								aria-label={automationText(`insert_${placeholder}`)}
								onClick={() => insert(`{${placeholder}}`)}
								disabled={disabled}
								data-flx="soverix-automation.automation-message-editor.insert-placeholder"
							>
								{`{${placeholder}}`}
							</Button>
						</Tooltip>
					))}
				</div>
				<Combobox<string | null>
					value={null}
					options={links.map(option)}
					onChange={(id) => {
						const channel = links.find((candidate) => candidate.id === id);
						if (channel) insert(channelLinkText(channel, links));
					}}
					placeholder={automationText('insertChannel')}
					aria-label={automationText('insertChannel')}
					renderOption={renderChannelOption}
					disabled={disabled}
					data-flx="soverix-automation.automation-message-editor.insert-channel"
				/>
				<div className={styles.muted} data-flx="soverix-automation.automation-message-editor.hint">
					{module === 'goodbye'
						? `${automationText('channelHint')} ${automationText('goodbyeHint')}`
						: automationText('channelHint')}
				</div>
				<AutomationPreview
					guildId={guildId}
					module={module}
					text={stored.text}
					data-flx="soverix-automation.automation-message-editor.preview"
				/>
				{footer}
			</section>
		);
	},
);
