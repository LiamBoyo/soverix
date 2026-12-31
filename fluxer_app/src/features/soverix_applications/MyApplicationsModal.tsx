// SPDX-License-Identifier: AGPL-3.0-or-later

import * as Modal from '@app/features/app/components/dialogs/Modal';
import {GuildIcon} from '@app/features/guild/components/popouts/GuildIcon';
import {ApplicationApi, applicationErrorText} from '@app/features/soverix_applications/ApplicationApi';
import {openApplication} from '@app/features/soverix_applications/ApplicationCommands';
import {applicationText} from '@app/features/soverix_applications/ApplicationMessages';
import {ApplicationStatus} from '@app/features/soverix_applications/ApplicationStatus';
import Applications from '@app/features/soverix_applications/Applications';
import styles from '@app/features/soverix_applications/Applications.module.css';
import onboardingStyles from '@app/features/soverix_onboarding/Onboarding.module.css';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {getFormattedShortDate} from '@app/features/user/utils/DateFormatting';
import type {SoverixApplicationGuild} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect} from 'react';

const MODAL_KEY = 'soverix-my-applications';

interface CardProps {
	guild: SoverixApplicationGuild;
	date: string;
	children: React.ReactNode;
}

const Card: React.FC<CardProps> = observer(({guild, date, children}) => (
	<button
		type="button"
		className={styles.card}
		onClick={() => openApplication({guildId: guild.id, invite: null})}
		data-flx="soverix-applications.my-applications.card"
	>
		<GuildIcon
			id={guild.id}
			name={guild.name}
			icon={guild.icon}
			sizePx={40}
			className={styles.icon}
			data-flx="soverix-applications.my-applications.icon"
		/>
		<span className={styles.communityText} data-flx="soverix-applications.my-applications.text">
			<span className={styles.communityName} dir="auto" data-flx="soverix-applications.my-applications.name">
				{guild.name}
			</span>
			<span className={styles.meta} data-flx="soverix-applications.my-applications.date">
				{getFormattedShortDate(date)}
			</span>
		</span>
		{children}
	</button>
));

const MyApplicationsModal: React.FC = observer(() => {
	useLingui();
	useEffect(() => void Applications.ensure(0), []);
	const {list, offers} = Applications;
	const drop = async (guildId: string) => {
		try {
			await ApplicationApi.dropOffer(guildId);
			Applications.removeOffer(guildId);
		} catch (failure) {
			ToastCommands.error(applicationErrorText(failure));
		}
	};
	return (
		<Modal.Root size="medium" data-flx="soverix-applications.my-applications.root">
			<Modal.Header title={applicationText('mine')} data-flx="soverix-applications.my-applications.header" />
			<Modal.Content data-flx="soverix-applications.my-applications.content">
				<Modal.ContentLayout data-flx="soverix-applications.my-applications.layout">
					<div className={styles.cards} data-flx="soverix-applications.my-applications.cards">
						{list.length === 0 && offers.length === 0 && (
							<p className={onboardingStyles.muted} data-flx="soverix-applications.my-applications.empty">
								{applicationText('mineEmpty')}
							</p>
						)}
						{offers.map(({guild, created_at: date}) => (
							<div key={guild.id} className={styles.cards} data-flx="soverix-applications.my-applications.offer">
								<Card guild={guild} date={date} data-flx="soverix-applications.my-applications.offer-card">
									<span className={styles.status} data-flx="soverix-applications.my-applications.offer-status">
										{applicationText('offer')}
									</span>
								</Card>
								<Button
									variant="secondary"
									small
									fitContent
									onClick={() => void drop(guild.id)}
									data-flx="soverix-applications.my-applications.drop"
								>
									{applicationText('dropOffer')}
								</Button>
							</div>
						))}
						{list
							.filter(({guild}) => offers.every((offer) => offer.guild.id !== guild.id))
							.map(({guild, status, changed_at: date}) => (
								<Card key={guild.id} guild={guild} date={date} data-flx="soverix-applications.my-applications.own-card">
									<ApplicationStatus status={status} data-flx="soverix-applications.my-applications.status" />
								</Card>
							))}
					</div>
				</Modal.ContentLayout>
			</Modal.Content>
		</Modal.Root>
	);
});

export function openMyApplicationsModal(): void {
	ModalCommands.pushWithKey(
		modal(() => <MyApplicationsModal data-flx="soverix-applications.open-my-applications-modal.modal" />),
		MODAL_KEY,
	);
}
