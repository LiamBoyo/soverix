// SPDX-License-Identifier: AGPL-3.0-or-later

import {GuildSettingsModal} from '@app/features/app/components/dialogs/LoadableSettingsModals';
import Guilds from '@app/features/guild/state/Guilds';
import * as RouterUtils from '@app/features/navigation/utils/RouterUtils';
import Permission from '@app/features/permissions/state/Permission';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import * as UnsavedChangesCommands from '@app/features/ui/commands/UnsavedChangesCommands';
import UnsavedChanges from '@app/features/ui/state/UnsavedChanges';
import {
	type GuildSettingsTabType,
	getGuildSettingsTabs,
} from '@app/features/user/components/settings_utils/GuildSettingsConstants';
import {useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import {useEffect} from 'react';

/** For the mobile app, which shows the window in a web view and closes that together with it. */
const OPENED_EVENT = 'soverix:settings-opened';
const CLOSED_EVENT = 'soverix:settings-closed';
/** Asks for closing, for the back button of the phone. Cancelled: the window takes care of it. */
const CLOSE_REQUEST_EVENT = 'soverix:settings-close';

interface SettingsLink {
	guildId: string;
	tab: string;
}

/**
 * `/channels/<community>?settings=<tab>` opens that tab of the community settings. Taken from the address the page was
 * loaded with: by now the router may have gone on to a channel or to the sign-in, without the query.
 */
function readSettingsLink(): SettingsLink | null {
	const {pathname, search} = new URL(performance.getEntriesByType('navigation')[0]?.name ?? window.location.href);
	const guildId = /^\/channels\/(\d+)(?:\/|$)/.exec(pathname)?.[1];
	const tab = new URLSearchParams(search).get('settings');
	return guildId && tab && /^[a-z_]{1,40}$/.test(tab) ? {guildId, tab} : null;
}

let pending = readSettingsLink();

const LinkedGuildSettings = ({guildId, tab}: {guildId: string; tab: GuildSettingsTabType}) => {
	useEffect(() => {
		const close = (event: Event) => {
			event.preventDefault();
			const unsaved = Object.entries(UnsavedChanges.unsavedChanges).find(([, changed]) => changed)?.[0];
			if (unsaved) UnsavedChangesCommands.triggerFlashEffect(unsaved);
			else ModalCommands.popByModalType('guild-settings');
		};
		window.addEventListener(CLOSE_REQUEST_EVENT, close);
		window.dispatchEvent(new CustomEvent(OPENED_EVENT));
		return () => {
			window.removeEventListener(CLOSE_REQUEST_EVENT, close);
			window.dispatchEvent(new CustomEvent(CLOSED_EVENT));
		};
	}, []);
	return (
		<GuildSettingsModal
			guildId={guildId}
			initialTab={tab}
			data-flx="soverix-settings-link.linked-guild-settings.guild-settings-modal"
		/>
	);
};

/**
 * Shows nothing. Opens the tab as soon as the menu would offer it to this user: the address gives no access, the
 * server checks every request of the tab as always.
 */
export const SettingsLinkOpener = observer(({guildId}: {guildId: string}) => {
	const {i18n} = useLingui();
	const link = pending?.guildId === guildId ? pending : null;
	const tab =
		link && Guilds.getGuild(guildId)
			? getGuildSettingsTabs(i18n, guildId).find(({type, permission}) => {
					const needed = permission === undefined ? [] : [permission].flat();
					return type === link.tab && (needed.length === 0 || needed.some((bit) => Permission.can(bit, {guildId})));
				})
			: undefined;
	const type = tab?.type;
	useEffect(() => {
		if (!type || !pending) return;
		pending = null;
		// So that loading the page again does not open it again.
		if (window.location.search) RouterUtils.replaceWith(window.location.pathname);
		ModalCommands.push(
			ModalCommands.modal(
				() => (
					<LinkedGuildSettings
						guildId={guildId}
						tab={type}
						data-flx="soverix-settings-link.settings-link-opener.linked-guild-settings"
					/>
				),
				'guild-settings',
			),
		);
	}, [guildId, type]);
	return null;
});
