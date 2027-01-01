// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/app/components/dialogs/components/ClientInfo.module.css';
import {ExternalLink} from '@app/features/app/components/shared/ExternalLink';
import {UNKNOWN_DESCRIPTOR} from '@app/features/i18n/utils/CommonMessageDescriptors';
import {
	formatClientBuildInfo,
	getBuildVersionLabel,
	getClientInfo,
	getClientInfoSync,
} from '@app/features/platform/utils/ClientInfo';
import {SOVERIX_SOURCE_URL, sourceCodeText} from '@app/features/soverix_source/SourceCode';
import * as TextCopyCommands from '@app/features/ui/commands/TextCopyCommands';
import FocusRing from '@app/features/ui/focus_ring/FocusRing';
import {Tooltip} from '@app/features/ui/tooltip/Tooltip';
import {isDesktop} from '@app/features/ui/utils/NativeUtils';
import {msg} from '@lingui/core/macro';
import {useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import {useEffect, useState} from 'react';

const CLICK_TO_COPY_DESCRIPTOR = msg({
	message: 'Click to copy',
	comment: 'Short label in the settings dialog client info.',
});
export const ClientInfo = observer(() => {
	const {i18n} = useLingui();
	const [clientInfo, setClientInfo] = useState(getClientInfoSync());
	useEffect(() => {
		let mounted = true;
		void getClientInfo().then((info) => {
			if (!mounted) return;
			setClientInfo(info);
		});
		return () => {
			mounted = false;
		};
	}, []);
	const unknownLabel = i18n._(UNKNOWN_DESCRIPTOR);
	const browserName = clientInfo.browserName || unknownLabel;
	const browserVersion = clientInfo.browserVersion || '';
	const osName = clientInfo.osName || unknownLabel;
	const rawOsVersion = clientInfo.osVersion ?? '';
	const isDesktopApp = isDesktop();
	const osArchitecture = clientInfo.desktopArch ?? clientInfo.arch;
	const shouldShowOsVersion = Boolean(rawOsVersion) && (isDesktopApp || osName !== 'macOS');
	const osVersionForDisplay = shouldShowOsVersion ? rawOsVersion : undefined;
	const buildOsDescription = () => {
		const parts = [osName];
		if (osVersionForDisplay) {
			parts.push(osVersionForDisplay);
		}
		const archSuffix = osArchitecture ? ` (${osArchitecture})` : '';
		return `${parts.join(' ')}${archSuffix}`.trim();
	};
	const osDescription = buildOsDescription();
	const buildVersion = getBuildVersionLabel();
	// Soverix: the desktop shell rarely changes, so show the version of the client that really runs.
	// The shell version is part of the copied build info.
	const buildLabel = `Soverix ${isDesktopApp ? 'Desktop' : 'Web'} ${buildVersion}`;
	const onClick = () => {
		TextCopyCommands.copy(i18n, formatClientBuildInfo(clientInfo, {unknownLabel}));
	};
	return (
		<div className={styles.container} data-flx="app.client-info.container">
			<Tooltip text={i18n._(CLICK_TO_COPY_DESCRIPTOR)} data-flx="app.client-info.tooltip">
				<FocusRing data-flx="app.client-info.focus-ring">
					<button type="button" onClick={onClick} className={styles.button} data-flx="app.client-info.button.click">
						<span data-flx="app.client-info.span--2">{buildLabel}</span>
						<span data-flx="app.client-info.span--4">
							{browserName} {browserVersion}
						</span>
						<span data-flx="app.client-info.span--5">{osDescription}</span>
					</button>
				</FocusRing>
			</Tooltip>
			<Tooltip text={sourceCodeText('details')} data-flx="app.client-info.source-tooltip">
				<span className={styles.source} data-flx="app.client-info.source">
					<ExternalLink href={SOVERIX_SOURCE_URL} className={styles.sourceLink} data-flx="app.client-info.source-link">
						{sourceCodeText('label')}
					</ExternalLink>
				</span>
			</Tooltip>
		</div>
	);
});
