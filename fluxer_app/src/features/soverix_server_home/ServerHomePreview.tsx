// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Guild} from '@app/features/guild/models/Guild';
import styles from '@app/features/soverix_server_home/ServerHome.module.css';
import {type ServerHomeTextKey, serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import type {HomeTeamPerson} from '@app/features/soverix_server_home/ServerHomePeople';
import {ServerHomeView} from '@app/features/soverix_server_home/ServerHomeView';
import {getFormattedShortDate} from '@app/features/user/utils/DateFormatting';
import type {SoverixHomeBlock, SoverixHomeCover} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

/* Made up on purpose: the preview never asks who is really active here. The addresses lead nowhere either. */
const RANKED: ReadonlyArray<[name: string, share: number]> = [
	['Luna', 100],
	['Marci', 85],
	['Nóri', 70],
	['Pixel', 55],
	['Zoé', 40],
	['Bence', 25],
];
const NEW = ['Kitti', 'Áron', 'Milo'];
const TEAM: ReadonlyArray<[name: string, title: ServerHomeTextKey]> = [
	['Dóri', 'sampleFounder'],
	['Olivér', 'sampleAdmin'],
	['Csenge', 'sampleModerator'],
	['Robi', 'sampleEvents'],
];
const CONTACT = {
	email: 'hello@example.com',
	profiles: [
		{site: 'website', url: 'https://example.com/'},
		{site: 'twitter', url: 'https://twitter.com/example'},
		{site: 'youtube', url: 'https://youtube.com/@example'},
		{site: 'discord', url: 'https://discord.gg/example'},
	],
} as const;
const DAY_MS = 86_400_000;

const samplePerson = (name: string) => ({id: `sample-${name}`, name, user: null});

interface ServerHomePreviewProps {
	guild: Guild;
	blocks: ReadonlyArray<SoverixHomeBlock>;
	cover: SoverixHomeCover | null | undefined;
	/** Empty: nobody has been chosen yet. */
	team: ReadonlyArray<HomeTeamPerson>;
}

/** The unsaved page. What is made up in it is marked as a sample. Nothing in it can be used, screen readers skip it. */
export const ServerHomePreview: React.FC<ServerHomePreviewProps> = observer(({guild, blocks, cover, team}) => {
	useLingui();
	const contact = blocks.find(({type}) => type === 'contact');
	const sampleTeam = team.length === 0;
	const sampleContact = !contact?.email && !contact?.profiles;
	return (
		<>
			<div data-flx="soverix-server-home.server-home-preview.header">
				<h2 className={styles.sectionTitlePlain} data-flx="soverix-server-home.server-home-preview.title">
					{serverHomeText('preview')}
				</h2>
				<p className={styles.muted} data-flx="soverix-server-home.server-home-preview.note">
					{serverHomeText(blocks.length > 0 ? 'previewNote' : 'previewEmpty')}
				</p>
			</div>
			{blocks.length > 0 && (
				<div className={styles.preview} inert data-flx="soverix-server-home.server-home-preview.preview">
					<ServerHomeView
						guild={guild}
						blocks={blocks}
						cover={cover}
						ranking={{
							state: 'ready',
							people: RANKED.map(([name, share], index) => ({...samplePerson(name), rank: index + 1, share})),
						}}
						newcomers={{
							state: 'ready',
							people: NEW.map((name, index) => ({
								...samplePerson(name),
								joined: getFormattedShortDate(Date.now() - index * DAY_MS),
							})),
						}}
						team={
							sampleTeam ? TEAM.map(([name, title]) => ({...samplePerson(name), title: serverHomeText(title)})) : team
						}
						contact={sampleContact ? CONTACT : undefined}
						samples={[
							'ranking',
							'newcomers',
							...(sampleTeam ? (['team'] as const) : []),
							...(sampleContact ? (['contact'] as const) : []),
						]}
						data-flx="soverix-server-home.server-home-preview.view"
					/>
				</div>
			)}
		</>
	);
});
