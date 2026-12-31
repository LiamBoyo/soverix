// SPDX-License-Identifier: AGPL-3.0-or-later

import {getOverrideMemberLabel} from '@app/features/app/components/dialogs/shared/AddOverrideMemberSearch';
import Guilds from '@app/features/guild/state/Guilds';
import {applicationText} from '@app/features/soverix_applications/ApplicationMessages';
import type {ApplicationSettingsDraft} from '@app/features/soverix_applications/ApplicationSettingsDraft';
import styles from '@app/features/soverix_applications/Applications.module.css';
import automationStyles from '@app/features/soverix_automation/Automation.module.css';
import {WordFilterChips} from '@app/features/soverix_automation/WordFilterList';
import {useFoundMembers} from '@app/features/soverix_server_home/ServerHomeTeamEditor';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {
	SOVERIX_APPLICATION_MAX_REVIEWER_ROLES,
	SOVERIX_APPLICATION_MAX_REVIEWER_USERS,
} from '@fluxer/constants/src/SoverixApplicationConstants';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useState} from 'react';

type Reviewers = Pick<ApplicationSettingsDraft, 'reviewerRoleIds' | 'reviewers'>;

interface ReviewersEditorProps extends Reviewers {
	guildId: string;
	/** Only the owner and administrators. The others see who it is. */
	canChoose: boolean;
	disabled: boolean;
	onChange: (patch: Partial<Reviewers>) => void;
}

export const ReviewersEditor: React.FC<ReviewersEditorProps> = observer(
	({guildId, reviewerRoleIds, reviewers, canChoose, disabled, onChange}) => {
		useLingui();
		const [query, setQuery] = useState('');
		const found = useFoundMembers(guildId, query, new Set(reviewers.map(({id}) => id)));
		// Everybody has the first one.
		const roles = Guilds.getGuildRoles(guildId).filter(({id}) => id !== guildId);
		const isLocked = disabled || !canChoose;
		return (
			<>
				<div className={styles.note} role="note" data-flx="soverix-applications.reviewers-editor.visible">
					{applicationText('reviewersVisible')}
				</div>
				{!canChoose && (
					<div className={automationStyles.muted} data-flx="soverix-applications.reviewers-editor.locked">
						{applicationText('reviewersLocked')}
					</div>
				)}
				<Combobox<string | null>
					label={applicationText('reviewerRoles')}
					value={null}
					options={roles
						.filter(({id}) => !reviewerRoleIds.includes(id))
						.map(({id, name}) => ({value: id as string | null, label: name}))}
					onChange={(id) => id && onChange({reviewerRoleIds: [...reviewerRoleIds, id]})}
					placeholder={applicationText('chooseRole')}
					disabled={isLocked || reviewerRoleIds.length >= SOVERIX_APPLICATION_MAX_REVIEWER_ROLES}
					data-flx="soverix-applications.reviewers-editor.role"
				/>
				<WordFilterChips
					items={reviewerRoleIds.map((id) => ({
						id,
						label: roles.find((role) => role.id === id)?.name ?? applicationText('unknownRole'),
					}))}
					disabled={isLocked}
					onRemove={(id) => onChange({reviewerRoleIds: reviewerRoleIds.filter((other) => other !== id)})}
					data-flx="soverix-applications.reviewers-editor.role-chips"
				/>
				<Combobox<string | null>
					label={applicationText('reviewerMembers')}
					value={null}
					options={found.map((member) => ({
						value: member.user.id as string | null,
						label: getOverrideMemberLabel(member, guildId),
					}))}
					onChange={(id) => {
						const member = found.find(({user}) => user.id === id);
						if (!member) return;
						onChange({reviewers: [...reviewers, {id: member.user.id, name: getOverrideMemberLabel(member, guildId)}]});
						setQuery('');
					}}
					onInputValueChange={setQuery}
					filterOption={() => true}
					placeholder={applicationText('chooseMember')}
					disabled={isLocked || reviewers.length >= SOVERIX_APPLICATION_MAX_REVIEWER_USERS}
					data-flx="soverix-applications.reviewers-editor.member"
				/>
				<WordFilterChips
					items={reviewers.map(({id, name}) => ({
						id,
						label: name ?? applicationText('deletedUser'),
					}))}
					disabled={isLocked}
					onRemove={(id) => onChange({reviewers: reviewers.filter((other) => other.id !== id)})}
					data-flx="soverix-applications.reviewers-editor.member-chips"
				/>
			</>
		);
	},
);
