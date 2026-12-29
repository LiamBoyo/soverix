// SPDX-License-Identifier: AGPL-3.0-or-later

import {SettingsSection} from '@app/features/app/components/dialogs/shared/SettingsSection';
import News from '@app/features/soverix_news/News';
import {newsText} from '@app/features/soverix_news/NewsMessages';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useState} from 'react';

/** Belongs to the account, so it counts on every device. */
export const NewsAutoShowSwitch: React.FC = observer(() => {
	useLingui();
	const [saving, setSaving] = useState(false);
	const change = async (value: boolean) => {
		setSaving(true);
		try {
			await News.setAutoShow(value);
		} catch {
			ToastCommands.createToast({type: 'error', children: newsText('errorSave')});
		} finally {
			setSaving(false);
		}
	};
	return (
		<Switch
			label={newsText('autoShow')}
			description={newsText('autoShowHint')}
			value={News.autoShow}
			onChange={(value) => void change(value)}
			disabled={saving}
			data-flx="soverix-news.news-auto-show-switch.switch"
		/>
	);
});

/** Settings, Notifications. */
export const NewsSettingsSection: React.FC = observer(() => {
	useLingui();
	if (!News.enabled) return null;
	return (
		<SettingsSection id="soverix-news" title={newsText('title')} data-flx="soverix-news.news-settings-section.section">
			<NewsAutoShowSwitch data-flx="soverix-news.news-settings-section.switch" />
		</SettingsSection>
	);
});
