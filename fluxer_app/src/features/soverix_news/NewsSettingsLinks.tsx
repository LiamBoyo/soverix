// SPDX-License-Identifier: AGPL-3.0-or-later

import {Routes} from '@app/app/Routes';
import RuntimeConfig from '@app/features/app/state/RuntimeConfig';
import News from '@app/features/soverix_news/News';
import {newsText} from '@app/features/soverix_news/NewsMessages';
import {openNewsModal} from '@app/features/soverix_news/NewsModal';
import {openExternalUrl} from '@app/features/ui/utils/NativeUtils';
import {useLingui} from '@lingui/react';
import {type Icon, PulseIcon, QuestionIcon, SparkleIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

const STATUS_URL = 'https://soverixstatus.com';

export interface NewsSettingsLink {
	key: 'news' | 'help' | 'status';
	icon: Icon;
	label: string;
	/** For screen readers. null: opens here. */
	externalHint: string | null;
	/** Set while there is something unread. */
	attention: string | undefined;
	onClick: () => void;
}

/** The end of the user settings, above signing out. The desktop and the mobile view draw it with their own rows. */
export const NewsSettingsLinks: React.FC<{render: (link: NewsSettingsLink) => React.ReactNode}> = observer(
	({render}) => {
		useLingui();
		const external = (key: 'help' | 'status', icon: Icon, label: string, url: string): NewsSettingsLink => ({
			key,
			icon,
			label,
			externalHint: newsText('opensInBrowser'),
			attention: undefined,
			onClick: () => void openExternalUrl(url),
		});
		const links: Array<NewsSettingsLink> = [
			external('help', QuestionIcon, newsText('helpCenter'), Routes.help()),
			external('status', PulseIcon, newsText('serviceStatus'), RuntimeConfig.statusPageUrl || STATUS_URL),
		];
		if (News.available) {
			links.unshift({
				key: 'news',
				icon: SparkleIcon,
				label: newsText('title'),
				externalHint: null,
				attention: News.hasUnread ? newsText('unread') : undefined,
				onClick: () => openNewsModal('menu'),
			});
		}
		return links.map(render);
	},
);
