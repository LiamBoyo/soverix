// SPDX-License-Identifier: AGPL-3.0-or-later

import {renderChannelOption} from '@app/features/channel/components/ChannelOptionLabel';
import Channels from '@app/features/channel/state/Channels';
import Guilds from '@app/features/guild/state/Guilds';
import styles from '@app/features/soverix_automation/Automation.module.css';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import type {LinkableChannel} from '@app/features/soverix_automation/AutomationText';
import {WordFilterChips} from '@app/features/soverix_automation/WordFilterList';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {SOVERIX_WORD_FILTER_MAX_EXEMPT} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {SoverixWordFilterSettings} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

type Exemptions = Pick<SoverixWordFilterSettings, 'exempt_moderators' | 'exempt_role_ids' | 'exempt_channel_ids'>;

interface WordFilterExemptionsProps {
	guildId: string;
	draft: Exemptions;
	disabled: boolean;
	onChange: (patch: Partial<Exemptions>) => void;
}

/** Who and where is not checked. For the word filter and the message protection. */
export const WordFilterExemptions: React.FC<WordFilterExemptionsProps> = observer(
	({guildId, draft, disabled, onChange}) => {
		useLingui();
		const exemption = (key: 'exempt_role_ids' | 'exempt_channel_ids', all: ReadonlyArray<LinkableChannel>) => {
			const ids = draft[key];
			return {
				chips: ids.map((id) => ({
					id,
					label: all.find((item) => item.id === id)?.name ?? automationText('wordsUnknown'),
				})),
				options: all
					.filter(({id}) => !ids.includes(id))
					.map(({id, name}) => ({value: id as string | null, label: name})),
				full: ids.length >= SOVERIX_WORD_FILTER_MAX_EXEMPT,
				add: (id: string | null) => id && onChange({[key]: [...ids.filter((other) => other !== id), id]}),
				remove: (id: string) => onChange({[key]: ids.filter((other) => other !== id)}),
			};
		};
		const roles = exemption('exempt_role_ids', Guilds.getGuildRoles(guildId));
		const channels = exemption(
			'exempt_channel_ids',
			Channels.getGuildChannels(guildId).map(({id, name}) => ({id, name: name ?? ''})),
		);
		return (
			<div className={styles.test} data-flx="soverix-automation.word-filter-exemptions.section">
				<h3 className={styles.cardTitle} data-flx="soverix-automation.word-filter-exemptions.title">
					{automationText('wordsExempt')}
				</h3>
				<Switch
					label={automationText('wordsExemptModerators')}
					description={automationText('wordsExemptModeratorsNote')}
					value={draft.exempt_moderators}
					onChange={(exempt_moderators) => onChange({exempt_moderators})}
					disabled={disabled}
					data-flx="soverix-automation.word-filter-exemptions.exempt-moderators"
				/>
				<Combobox<string | null>
					label={automationText('wordsExemptRoles')}
					value={null}
					options={roles.options}
					onChange={roles.add}
					placeholder={automationText('wordsChooseRole')}
					disabled={disabled || roles.full}
					data-flx="soverix-automation.word-filter-exemptions.exempt-role"
				/>
				<WordFilterChips
					items={roles.chips}
					disabled={disabled}
					onRemove={roles.remove}
					data-flx="soverix-automation.word-filter-exemptions.exempt-role-chips"
				/>
				<Combobox<string | null>
					label={automationText('wordsExemptChannels')}
					value={null}
					options={channels.options}
					onChange={channels.add}
					placeholder={automationText('wordsChooseChannel')}
					renderOption={renderChannelOption}
					disabled={disabled || channels.full}
					data-flx="soverix-automation.word-filter-exemptions.exempt-channel"
				/>
				<WordFilterChips
					items={channels.chips}
					disabled={disabled}
					onRemove={channels.remove}
					data-flx="soverix-automation.word-filter-exemptions.exempt-channel-chips"
				/>
			</div>
		);
	},
);
