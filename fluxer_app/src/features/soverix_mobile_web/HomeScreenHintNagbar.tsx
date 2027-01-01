// SPDX-License-Identifier: AGPL-3.0-or-later

import {ConfirmModal} from '@app/features/app/components/dialogs/ConfirmModal';
import {Nagbar} from '@app/features/app/components/layout/Nagbar';
import {NagbarButton} from '@app/features/app/components/layout/NagbarButton';
import {NagbarContent} from '@app/features/app/components/layout/NagbarContent';
import {NAGBAR_TONES, NagbarToneKind} from '@app/features/app/components/layout/NagbarTones';
import HomeScreenHint from '@app/features/soverix_mobile_web/HomeScreenHint';
import styles from '@app/features/soverix_mobile_web/HomeScreenHint.module.css';
import {homeScreenHintText} from '@app/features/soverix_mobile_web/HomeScreenHintMessages';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';

const Steps = observer(() => {
	useLingui();
	const keys = HomeScreenHint.isIos
		? (['ios_1', 'ios_2', 'last'] as const)
		: (['android_1', 'android_2', 'last'] as const);
	return (
		<>
			<p data-flx="soverix-mobile-web.home-screen-hint.intro">{homeScreenHintText('intro')}</p>
			<ol className={styles.steps} data-flx="soverix-mobile-web.home-screen-hint.steps">
				{keys.map((key) => (
					<li key={key} data-flx="soverix-mobile-web.home-screen-hint.step">
						{homeScreenHintText(key)}
					</li>
				))}
			</ol>
		</>
	);
});

const openSteps = () =>
	ModalCommands.push(
		modal(() => (
			<ConfirmModal
				title={homeScreenHintText('title')}
				description={<Steps data-flx="soverix-mobile-web.home-screen-hint.modal-steps" />}
				secondaryText={homeScreenHintText('close')}
				data-flx="soverix-mobile-web.home-screen-hint.modal"
			/>
		)),
	);

export const HomeScreenHintNagbar = observer(({isMobile}: {isMobile: boolean}) => {
	useLingui();
	return (
		<Nagbar
			isMobile={isMobile}
			backgroundColor={NAGBAR_TONES[NagbarToneKind.BRAND].backgroundColor}
			textColor={NAGBAR_TONES[NagbarToneKind.BRAND].textColor}
			dismissible
			onDismiss={HomeScreenHint.dismiss}
			data-flx="soverix-mobile-web.home-screen-hint.nagbar"
		>
			<NagbarContent
				isMobile={isMobile}
				onDismiss={HomeScreenHint.dismiss}
				message={homeScreenHintText('banner')}
				actions={
					<NagbarButton isMobile={isMobile} onClick={openSteps} data-flx="soverix-mobile-web.home-screen-hint.button">
						{homeScreenHintText('how')}
					</NagbarButton>
				}
				data-flx="soverix-mobile-web.home-screen-hint.nagbar-content"
			/>
		</Nagbar>
	);
});
