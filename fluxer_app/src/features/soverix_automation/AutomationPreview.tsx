// SPDX-License-Identifier: AGPL-3.0-or-later

import {getActiveInstanceProductName} from '@app/features/app/state/ActiveInstanceProductName';
import Guilds from '@app/features/guild/state/Guilds';
import {SafeMarkdown} from '@app/features/messaging/components/markdown';
import {MarkdownContext} from '@app/features/messaging/components/markdown/renderers/RendererTypes';
import styles from '@app/features/soverix_automation/Automation.module.css';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {AUTOMATION_TAG, getAutomationSender} from '@app/features/soverix_automation/AutomationSender';
import Users from '@app/features/user/state/Users';
import {
	escapeSoverixAutomationName,
	renderSoverixAutomationText,
	type SoverixAutomationModule,
} from '@fluxer/constants/src/SoverixAutomationConstants';
import {observer} from 'mobx-react-lite';
import type React from 'react';

interface AutomationPreviewProps {
	guildId: string;
	module: SoverixAutomationModule;
	/** The text as the API stores it, with <#id> links. */
	text: string;
}

/** The unsaved text with the name of the current user and this community. Filled in by the same code as on the server. */
export const AutomationPreview: React.FC<AutomationPreviewProps> = observer(({guildId, module, text}) => {
	const user = Users.currentUser;
	const guild = Guilds.getGuild(guildId);
	const sender = getAutomationSender();
	if (!user || !guild) return null;
	const name = escapeSoverixAutomationName(user.globalName || user.username);
	const content = renderSoverixAutomationText(text, {
		user: module === 'welcome' ? `<@${user.id}>` : name,
		username: name,
		server: escapeSoverixAutomationName(guild.name),
		membercount: String(guild.memberCount),
	});
	return (
		<div className={styles.section} data-flx="soverix-automation.automation-preview.section">
			<div className={styles.preview} data-flx="soverix-automation.automation-preview.preview">
				<div className={styles.muted} data-flx="soverix-automation.automation-preview.title">
					{automationText('preview')}
				</div>
				{content ? (
					<>
						<div className={styles.author} data-flx="soverix-automation.automation-preview.author">
							<span data-flx="soverix-automation.automation-preview.author-name">
								{sender?.name ?? getActiveInstanceProductName()}
							</span>
							<span className={styles.systemTag} data-flx="soverix-automation.automation-preview.system-tag">
								{sender ? AUTOMATION_TAG : automationText('systemTag')}
							</span>
						</div>
						<div className={styles.content} data-flx="soverix-automation.automation-preview.content">
							<SafeMarkdown
								content={content}
								options={{context: MarkdownContext.STANDARD_WITHOUT_JUMBO, guildId}}
								data-flx="soverix-automation.automation-preview.markdown"
							/>
						</div>
					</>
				) : (
					<div className={styles.muted} data-flx="soverix-automation.automation-preview.empty">
						{automationText('previewEmpty')}
					</div>
				)}
			</div>
			<div className={styles.muted} data-flx="soverix-automation.automation-preview.note">
				{automationText('previewNote')}
			</div>
		</div>
	);
});
