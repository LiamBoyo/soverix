// SPDX-License-Identifier: AGPL-3.0-or-later

import * as Modal from '@app/features/app/components/dialogs/Modal';
import {DesktopEntitySettingsView} from '@app/features/app/components/dialogs/shared/DesktopEntitySettingsView';
import {MobileEntitySettingsView} from '@app/features/app/components/dialogs/shared/MobileEntitySettingsView';
import {resolveSettingsTitle} from '@app/features/app/components/dialogs/shared/SettingsContentPresentation';
import {SettingsModalContainer} from '@app/features/app/components/dialogs/shared/SettingsModalLayout';
import settingsModalStyles from '@app/features/app/components/dialogs/shared/SettingsModalLayout.module.css';
import {LogView} from '@app/features/soverix_social/components/admin/LogView';
import {ReportsView} from '@app/features/soverix_social/components/admin/ReportsView';
import {SettingsView} from '@app/features/soverix_social/components/admin/SettingsView';
import styles from '@app/features/soverix_social/components/admin/SocialAdmin.module.css';
import {UsersView} from '@app/features/soverix_social/components/admin/UsersView';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialFeed} from '@app/features/soverix_social/state/SocialFeed';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as UnsavedChangesCommands from '@app/features/ui/commands/UnsavedChangesCommands';
import {MentionBadge} from '@app/features/ui/components/MentionBadge';
import MobileLayout from '@app/features/ui/state/MobileLayout';
import UnsavedChanges from '@app/features/ui/state/UnsavedChanges';
import userSettingsStyles from '@app/features/user/components/modals/UserSettingsModal.module.css';
import {useMobileNavigation} from '@app/features/user/hooks/useMobileNavigation';
import {useLingui} from '@lingui/react/macro';
import {ClockCounterClockwiseIcon, FlagIcon, type Icon, SlidersHorizontalIcon, UsersIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useMemo, useState} from 'react';

/** Unique ids: UnsavedChanges and the sidebar ids are global across settings modals. */
type AdminTabType =
	| 'soverix-social-reports'
	| 'soverix-social-users'
	| 'soverix-social-settings'
	| 'soverix-social-log';

interface AdminTab {
	readonly type: AdminTabType;
	readonly label: string;
	readonly icon: Icon;
}

const CATEGORY = 'soverix_social_moderation';
const OWNER_ID = 'soverix-social-admin';

function tabContent(tab: AdminTabType): React.ReactNode {
	switch (tab) {
		case 'soverix-social-reports':
			return <ReportsView data-flx="soverix-social.social-admin-modal.reports-view" />;
		case 'soverix-social-users':
			return <UsersView data-flx="soverix-social.social-admin-modal.users-view" />;
		case 'soverix-social-settings':
			return <SettingsView tabId={tab} data-flx="soverix-social.social-admin-modal.settings-view" />;
		case 'soverix-social-log':
			return <LogView data-flx="soverix-social.social-admin-modal.log-view" />;
	}
}

/**
 * Social moderation in the Fluxer settings window (the layout of User / Channel Settings): sidebar
 * with icons on desktop, the Fluxer mobile settings list on mobile, the unsaved-changes bar in the
 * header. Only Fluxer components; the Social parts are the four views.
 */
const SocialAdminModal = observer(() => {
	const {i18n} = useLingui();
	const tabs = useMemo<Array<AdminTab>>(
		() => [
			{type: 'soverix-social-reports', label: i18n._(S.adminTabReports), icon: FlagIcon},
			{type: 'soverix-social-users', label: i18n._(S.adminTabUsers), icon: UsersIcon},
			{type: 'soverix-social-settings', label: i18n._(S.adminTabSettings), icon: SlidersHorizontalIcon},
			{type: 'soverix-social-log', label: i18n._(S.adminTabLog), icon: ClockCounterClockwiseIcon},
		],
		[i18n],
	);
	const grouped = useMemo(() => ({[CATEGORY]: tabs}), [tabs]);
	const [selectedTab, setSelectedTab] = useState<AdminTabType>('soverix-social-reports');
	const mobileNav = useMobileNavigation<AdminTabType>();
	const isMobile = MobileLayout.enabled;
	const openReports = SocialFeed.me?.open_reports ?? 0;

	// The badge follows new reports while the window is open.
	useEffect(() => {
		void SocialFeed.loadMe();
		const timer = setInterval(() => void SocialFeed.loadMe(), 60_000);
		return () => clearInterval(timer);
	}, []);

	const activeTab = isMobile ? mobileNav.currentView?.tab : selectedTab;
	const handleClose = useCallback(() => {
		if (activeTab && UnsavedChanges.unsavedChanges[activeTab]) {
			UnsavedChangesCommands.triggerFlashEffect(activeTab);
			return;
		}
		ModalCommands.pop();
	}, [activeTab]);

	const presentTab = (tab: AdminTab) => ({
		label:
			tab.type === 'soverix-social-reports' && openReports > 0 ? (
				<span className={styles.navLabel} data-flx="soverix-social.social-admin-modal.nav-label">
					{tab.label}
					<MentionBadge
						mentionCount={openReports}
						size="small"
						data-flx="soverix-social.social-admin-modal.mention-badge"
					/>
				</span>
			) : (
				tab.label
			),
		requiresExplicitKeyboardActivation: false,
	});
	const currentTab = tabs.find((tab) => tab.type === activeTab);

	return (
		<Modal.Root
			size="fullscreen"
			className={settingsModalStyles.modalRoot}
			onClose={handleClose}
			data-flx="soverix-social.social-admin-modal.modal-root"
		>
			<Modal.ScreenReaderLabel text={i18n._(S.adminTitle)} data-flx="soverix-social.social-admin-modal.label" />
			<SettingsModalContainer fullscreen={true} data-flx="soverix-social.social-admin-modal.container">
				{isMobile ? (
					<MobileEntitySettingsView
						groupedSettingsTabs={grouped}
						currentTab={currentTab}
						mobileNav={mobileNav}
						onBack={() => (mobileNav.isRootView ? handleClose() : mobileNav.navigateBack())}
						onTabSelect={(tabType, title) => mobileNav.navigateTo(tabType as AdminTabType, title)}
						rootTitle={i18n._(S.adminTitle)}
						mobileTitle={resolveSettingsTitle(currentTab?.label ?? null, mobileNav.currentView?.title ?? null)}
						pageLinkHref={null}
						content={currentTab ? tabContent(currentTab.type) : null}
						dangerAction={null}
						hiddenCategories={[]}
						categoryLabels={{[CATEGORY]: i18n._(S.adminCategory)}}
						contentScrollerClassName={userSettingsStyles.mobileContentScroller}
						contentInnerClassName={userSettingsStyles.mobileContentInner}
						contentScrollerKey="soverix-social-admin-mobile-scroller"
						data-flx="soverix-social.social-admin-modal.mobile-view"
					/>
				) : (
					<DesktopEntitySettingsView
						groupedSettingsTabs={grouped}
						selectedTab={selectedTab}
						onTabSelect={setSelectedTab}
						overrideOwnerId={OWNER_ID}
						overrideTab={selectedTab}
						overrideBackLabel={null}
						sidebarTitle={i18n._(S.adminTitle)}
						settingsTitle={currentTab?.label ?? i18n._(S.adminTitle)}
						pageLinkHref={null}
						scrollKey={`soverix-social-admin-${selectedTab}`}
						idPrefix="soverix-social-admin"
						hiddenCategory=""
						categoryLabel={() => i18n._(S.adminCategory)}
						presentTab={presentTab}
						content={tabContent(selectedTab)}
						dangerAction={() => null}
						thresholdTargetId={null}
						data-flx="soverix-social.social-admin-modal.desktop-view"
					/>
				)}
			</SettingsModalContainer>
		</Modal.Root>
	);
});

export function openSocialAdminModal(): void {
	ModalCommands.push(
		modal(() => <SocialAdminModal data-flx="soverix-social.open-social-admin-modal.social-admin-modal" />),
	);
}
