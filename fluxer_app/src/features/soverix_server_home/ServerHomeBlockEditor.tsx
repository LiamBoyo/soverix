// SPDX-License-Identifier: AGPL-3.0-or-later

import {renderChannelOption} from '@app/features/channel/components/ChannelOptionLabel';
import automationStyles from '@app/features/soverix_automation/Automation.module.css';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {type LinkableChannel, toStoredText} from '@app/features/soverix_automation/AutomationText';
import styles from '@app/features/soverix_server_home/ServerHome.module.css';
import {type HomeBlockDraft, type HomeLinkDraft, newHomeLink} from '@app/features/soverix_server_home/ServerHomeDraft';
import {serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Button} from '@app/features/ui/button/Button';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Input, Textarea} from '@app/features/ui/components/form/FormInput';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {
	SOVERIX_HOME_LINK_LABEL_MAX_LENGTH,
	SOVERIX_HOME_LINK_URL_MAX_LENGTH,
	SOVERIX_HOME_MAX_LINKS,
	SOVERIX_HOME_NOTICE_MAX_LENGTH,
} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {findSoverixHomeLinkProblem} from '@fluxer/constants/src/SoverixServerHomeRules';
import {useLingui} from '@lingui/react';
import {CaretDownIcon, CaretUpIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

interface LinkEditorProps {
	link: HomeLinkDraft;
	channels: ReadonlyArray<LinkableChannel>;
	/** Say what is missing. Not while the link is still being written for the first time. */
	showProblem: boolean;
	disabled: boolean;
	onChange: (patch: Partial<HomeLinkDraft>) => void;
	onRemove: () => void;
}

const LinkEditor: React.FC<LinkEditorProps> = observer(
	({link, channels, showProblem, disabled, onChange, onRemove}) => {
		const problem = findSoverixHomeLinkProblem(link);
		const errorOf = (field: 'label' | 'url' | 'channel') =>
			problem === field && (showProblem || (field === 'url' && link.url.trim().length > 'https://'.length))
				? serverHomeText(`linkProblem_${field}`)
				: undefined;
		const options = channels.map(({id, name}) => ({value: id as string | null, label: name}));
		// A channel that is gone stays visible, so it can be replaced.
		if (link.channelId !== null && !channels.some(({id}) => id === link.channelId)) {
			options.push({value: link.channelId, label: serverHomeText('unknownChannel')});
		}
		return (
			<li className={styles.linkEditor} data-flx="soverix-server-home.link-editor.item">
				<Input
					label={serverHomeText('linkLabel')}
					value={link.label}
					maxLength={SOVERIX_HOME_LINK_LABEL_MAX_LENGTH}
					onChange={(event) => onChange({label: event.target.value})}
					error={errorOf('label')}
					disabled={disabled}
					data-flx="soverix-server-home.link-editor.label"
				/>
				<Combobox<string>
					label={serverHomeText('linkKind')}
					value={link.kind}
					options={(['url', 'channel'] as const).map((kind) => ({
						value: kind,
						label: serverHomeText(`linkKind_${kind}`),
					}))}
					onChange={(kind) => onChange({kind: kind === 'channel' ? 'channel' : 'url'})}
					isSearchable={false}
					disabled={disabled}
					data-flx="soverix-server-home.link-editor.kind"
				/>
				{link.kind === 'url' ? (
					<Input
						label={serverHomeText('linkUrl')}
						value={link.url}
						maxLength={SOVERIX_HOME_LINK_URL_MAX_LENGTH}
						placeholder="https://"
						onChange={(event) => onChange({url: event.target.value})}
						error={errorOf('url')}
						disabled={disabled}
						data-flx="soverix-server-home.link-editor.url"
					/>
				) : (
					<Combobox<string | null>
						label={serverHomeText('linkChannel')}
						value={link.channelId}
						options={options}
						onChange={(channelId) => onChange({channelId})}
						placeholder={serverHomeText('chooseChannel')}
						renderOption={renderChannelOption}
						error={errorOf('channel')}
						disabled={disabled}
						data-flx="soverix-server-home.link-editor.channel"
					/>
				)}
				<div className={styles.linkEditorEnd} data-flx="soverix-server-home.link-editor.end">
					<Button
						variant="secondary"
						small
						fitContent
						aria-label={`${serverHomeText('linkRemove')}: ${link.label}`}
						onClick={onRemove}
						disabled={disabled}
						data-flx="soverix-server-home.link-editor.remove"
					>
						{serverHomeText('linkRemove')}
					</Button>
				</div>
			</li>
		);
	},
);

interface ServerHomeBlockEditorProps {
	block: HomeBlockDraft;
	/** Channels that the text and the links can lead to. */
	channels: ReadonlyArray<LinkableChannel>;
	/** About the saved settings. */
	warnings: ReadonlyArray<string>;
	isFirst: boolean;
	isLast: boolean;
	showProblems: boolean;
	disabled: boolean;
	onChange: (patch: Partial<HomeBlockDraft>) => void;
	onMove: (step: -1 | 1) => void;
	/** More settings, shown while the block is on. */
	children?: React.ReactNode;
}

export const ServerHomeBlockEditor: React.FC<ServerHomeBlockEditorProps> = observer(
	({block, channels, warnings, isFirst, isLast, showProblems, disabled, onChange, onMove, children}) => {
		useLingui();
		const name = serverHomeText(`block_${block.type}`);
		const {unknown} = toStoredText(block.text, channels);
		const changeLink = (key: string, patch: Partial<HomeLinkDraft>) =>
			onChange({links: block.links.map((link) => (link.key === key ? {...link, ...patch} : link))});
		return (
			<li className={styles.blockCard} data-flx="soverix-server-home.server-home-block-editor.card">
				<div className={styles.blockRow} data-flx="soverix-server-home.server-home-block-editor.row">
					<div className={styles.blockMoves} data-flx="soverix-server-home.server-home-block-editor.moves">
						<Button
							variant="secondary"
							small
							square
							icon={
								<CaretUpIcon size={remFromPx(16)} data-flx="soverix-server-home.server-home-block-editor.up-icon" />
							}
							aria-label={`${serverHomeText('moveUp')}: ${name}`}
							onClick={() => onMove(-1)}
							disabled={disabled || isFirst}
							data-flx="soverix-server-home.server-home-block-editor.move-up"
						/>
						<Button
							variant="secondary"
							small
							square
							icon={
								<CaretDownIcon size={remFromPx(16)} data-flx="soverix-server-home.server-home-block-editor.down-icon" />
							}
							aria-label={`${serverHomeText('moveDown')}: ${name}`}
							onClick={() => onMove(1)}
							disabled={disabled || isLast}
							data-flx="soverix-server-home.server-home-block-editor.move-down"
						/>
					</div>
					<div className={styles.blockSwitch} data-flx="soverix-server-home.server-home-block-editor.switch-cell">
						<Switch
							label={name}
							description={serverHomeText(`block_${block.type}_hint`)}
							value={block.enabled}
							onChange={(enabled) => onChange({enabled})}
							disabled={disabled}
							data-flx="soverix-server-home.server-home-block-editor.enable"
						/>
					</div>
				</div>
				{block.enabled &&
					warnings.map((warning) => (
						<div
							key={warning}
							className={automationStyles.notice}
							role="status"
							data-flx="soverix-server-home.server-home-block-editor.warning"
						>
							{warning}
						</div>
					))}
				{block.enabled && children}
				{block.enabled && block.type === 'notice' && (
					<Textarea
						label={serverHomeText('noticeText')}
						value={block.text}
						onChange={(event) => onChange({text: event.target.value})}
						maxLength={SOVERIX_HOME_NOTICE_MAX_LENGTH}
						showCharacterCount
						minRows={3}
						error={unknown && `${automationText('errorUnknownChannel')} ${unknown}`}
						footer={
							<div className={styles.muted} data-flx="soverix-server-home.server-home-block-editor.notice-hint">
								{serverHomeText('noticeHint')}
							</div>
						}
						disabled={disabled}
						data-flx="soverix-server-home.server-home-block-editor.text"
					/>
				)}
				{block.enabled && block.type === 'links' && (
					<>
						{block.links.length > 0 && (
							<ul className={styles.plainList} data-flx="soverix-server-home.server-home-block-editor.links">
								{block.links.map((link) => (
									<LinkEditor
										key={link.key}
										link={link}
										channels={channels}
										showProblem={showProblems}
										disabled={disabled}
										onChange={(patch) => changeLink(link.key, patch)}
										onRemove={() => onChange({links: block.links.filter(({key}) => key !== link.key)})}
										data-flx="soverix-server-home.server-home-block-editor.link"
									/>
								))}
							</ul>
						)}
						<Button
							variant="secondary"
							small
							fitContent
							onClick={() => onChange({links: [...block.links, newHomeLink()]})}
							disabled={disabled || block.links.length >= SOVERIX_HOME_MAX_LINKS}
							data-flx="soverix-server-home.server-home-block-editor.add-link"
						>
							{serverHomeText('linkAdd')}
						</Button>
					</>
				)}
			</li>
		);
	},
);
