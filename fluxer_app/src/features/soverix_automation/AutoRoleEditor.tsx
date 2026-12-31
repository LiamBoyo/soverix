// SPDX-License-Identifier: AGPL-3.0-or-later

import {sortRolesByPosition} from '@app/features/app/components/dialogs/shared/PermissionComponents';
import {
	isRoleLockedFor,
	resolveRoleEditorActor,
} from '@app/features/guild/components/modals/guild_tabs/guild_roles_tab/RoleRules';
import Guilds from '@app/features/guild/state/Guilds';
import Permission from '@app/features/permissions/state/Permission';
import SessionManager from '@app/features/platform/state/AuthSession';
import styles from '@app/features/soverix_automation/Automation.module.css';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {autoRoleSummary} from '@app/features/soverix_automation/AutoRoleSummary';
import type {AutoRoleState} from '@app/features/soverix_automation/UseAutoRole';
import {WordFilterLength} from '@app/features/soverix_automation/WordFilterLength';
import {WordFilterChips} from '@app/features/soverix_automation/WordFilterList';
import Onboardings from '@app/features/soverix_onboarding/Onboardings';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {Spinner} from '@app/features/ui/components/Spinner';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import {
	isSoverixAutoRoleDangerous,
	SOVERIX_AUTO_ROLE_MAX_DELAY_MINUTES,
	SOVERIX_AUTO_ROLE_MAX_ROLES,
} from '@fluxer/constants/src/SoverixAutoRoleConstants';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';

const FIRST_DELAY_MINUTES = 10;

interface AutoRoleEditorProps {
	guildId: string;
	state: AutoRoleState;
	disabled: boolean;
}

export const AutoRoleEditor: React.FC<AutoRoleEditorProps> = observer(({guildId, state, disabled}) => {
	useLingui();
	const {saved, draft, loadError, change} = state;
	const guild = Guilds.getGuild(guildId);
	if (!saved || !draft || !guild) {
		return loadError ? (
			<div className={styles.error} role="alert" data-flx="soverix-automation.auto-role-editor.load-error">
				{loadError}
			</div>
		) : (
			<Spinner data-flx="soverix-automation.auto-role-editor.spinner" />
		);
	}
	const canEdit = Permission.can(Permissions.MANAGE_ROLES, {guildId});
	const locked = disabled || !canEdit;
	const nameOf = (id: string) => guild.roles[id]?.name ?? automationText('rolesUnknown');
	const actor = resolveRoleEditorActor(guild, SessionManager.userId ?? '');
	const options = sortRolesByPosition(
		Object.values(guild.roles).filter(
			(role) =>
				!role.isEveryone &&
				!role.managed &&
				!isSoverixAutoRoleDangerous(role.permissions) &&
				!isRoleLockedFor(actor, role) &&
				!draft.role_ids.includes(role.id) &&
				role.id !== draft.accept_role_id,
		),
	).map(({id, name}) => ({value: id as string | null, label: name}));
	const accept = draft.accept_role_id;
	const acceptIds = saved.accept_role_options.filter((id) => !draft.role_ids.includes(id));
	// The chosen one stays visible when it cannot be chosen any more, so it can be cleared.
	if (accept !== null && !acceptIds.includes(accept)) acceptIds.push(accept);
	// The problems are about the saved settings.
	const problems = saved.problems.filter(({role_id: id}) => draft.role_ids.includes(id) || accept === id);
	return (
		<section className={styles.section} data-flx="soverix-automation.auto-role-editor.section">
			<div data-flx="soverix-automation.auto-role-editor.header">
				<h2 className={styles.title} data-flx="soverix-automation.auto-role-editor.title">
					{automationText('rolesTitle')}
				</h2>
				<div className={styles.muted} data-flx="soverix-automation.auto-role-editor.description">
					{automationText('rolesDescription')}
				</div>
			</div>
			{!canEdit && (
				<div className={styles.notice} role="note" data-flx="soverix-automation.auto-role-editor.locked">
					{automationText('rolesLocked')}
				</div>
			)}
			<Switch
				label={automationText('rolesEnable')}
				value={draft.enabled}
				onChange={(enabled) => change({enabled})}
				disabled={locked}
				data-flx="soverix-automation.auto-role-editor.enable"
			/>
			{problems.length > 0 && (
				<div className={styles.test} role="status" data-flx="soverix-automation.auto-role-editor.problems">
					{problems.map(({code, role_id: id}) => (
						<div key={`${code}:${id}`} className={styles.error} data-flx="soverix-automation.auto-role-editor.problem">
							{code === 'accept_missing'
								? automationText('rolesProblem_accept_missing')
								: `${automationText(`rolesProblem_${code}`)} ${nameOf(id)}`}
						</div>
					))}
					<div className={styles.muted} data-flx="soverix-automation.auto-role-editor.stopped">
						{automationText('rolesStopped')}
					</div>
				</div>
			)}
			<div className={styles.preview} aria-live="polite" data-flx="soverix-automation.auto-role-editor.summary">
				<div className={styles.cardTitle} data-flx="soverix-automation.auto-role-editor.summary-title">
					{automationText('rolesSummaryTitle')}
				</div>
				<div data-flx="soverix-automation.auto-role-editor.summary-text">
					{autoRoleSummary({
						roleNames: draft.role_ids.map(nameOf),
						delayMinutes: draft.delay_minutes,
						needsAcceptance: accept !== null || draft.accept_rules,
					})}
				</div>
			</div>
			<Combobox<string | null>
				label={automationText('rolesPick')}
				value={null}
				options={options}
				onChange={(id) => id && change({role_ids: [...draft.role_ids, id]})}
				placeholder={automationText('wordsChooseRole')}
				disabled={locked || draft.role_ids.length >= SOVERIX_AUTO_ROLE_MAX_ROLES}
				data-flx="soverix-automation.auto-role-editor.role"
			/>
			<WordFilterChips
				items={draft.role_ids.map((id) => ({id, label: nameOf(id)}))}
				disabled={locked}
				onRemove={(id) => change({role_ids: draft.role_ids.filter((other) => other !== id)})}
				data-flx="soverix-automation.auto-role-editor.role-chips"
			/>
			<div className={styles.muted} data-flx="soverix-automation.auto-role-editor.role-note">
				{automationText('rolesPickNote')}
			</div>
			<Switch
				label={automationText('rolesDelay')}
				value={draft.delay_minutes > 0}
				onChange={(on) => change({delay_minutes: on ? FIRST_DELAY_MINUTES : 0})}
				disabled={locked}
				data-flx="soverix-automation.auto-role-editor.delay"
			/>
			{draft.delay_minutes > 0 && (
				<WordFilterLength
					label={automationText('rolesDelayLength')}
					minutes={draft.delay_minutes}
					min={1}
					max={SOVERIX_AUTO_ROLE_MAX_DELAY_MINUTES}
					units={['minute', 'hour', 'day']}
					disabled={locked}
					onChange={(minutes) => change({delay_minutes: minutes})}
					data-flx="soverix-automation.auto-role-editor.delay-length"
				/>
			)}
			{(Onboardings.enabled || draft.accept_rules) && (
				<Switch
					label={automationText('rolesAcceptRules')}
					description={automationText('rolesAcceptRulesNote')}
					value={draft.accept_rules}
					onChange={(on) => change({accept_rules: on})}
					disabled={locked}
					data-flx="soverix-automation.auto-role-editor.accept-rules"
				/>
			)}
			{draft.accept_rules && !saved.rules_available && (
				<div className={styles.notice} role="status" data-flx="soverix-automation.auto-role-editor.rules-missing">
					{automationText('rolesAcceptRulesMissing')}
				</div>
			)}
			<Combobox<string | null>
				label={automationText('rolesAccept')}
				value={accept}
				options={acceptIds.map((id) => ({value: id as string | null, label: nameOf(id)}))}
				onChange={(id) => change({accept_role_id: id ?? null})}
				placeholder={automationText('rolesAcceptNone')}
				isClearable
				disabled={locked || acceptIds.length === 0}
				data-flx="soverix-automation.auto-role-editor.accept"
			/>
			{saved.accept_available && acceptIds.length > 0 ? (
				<div className={styles.muted} data-flx="soverix-automation.auto-role-editor.accept-note">
					{automationText('rolesAcceptNote')}
				</div>
			) : (
				<div className={styles.notice} role="note" data-flx="soverix-automation.auto-role-editor.accept-unavailable">
					{automationText(saved.accept_available ? 'rolesAcceptEmpty' : 'rolesAcceptOff')}
				</div>
			)}
		</section>
	);
});
