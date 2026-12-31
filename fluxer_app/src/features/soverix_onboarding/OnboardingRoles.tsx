// SPDX-License-Identifier: AGPL-3.0-or-later

import {SelfAssignableRoleSectionBody} from '@app/features/guild/components/self_assignable_roles/SelfAssignableRoleSectionBody';
import {
	formatSectionReference,
	getSectionName,
} from '@app/features/guild/components/self_assignable_roles/SelfAssignableSectionName';
import type {GuildSelfAssignableRoleSection} from '@app/features/guild/models/Guild';
import Guilds from '@app/features/guild/state/Guilds';
import {getVisibleSelfAssignableRoleSections} from '@app/features/guild/utils/SelfAssignableRoles';
import GuildMembers from '@app/features/member/state/GuildMembers';
import SessionManager from '@app/features/platform/state/AuthSession';
import styles from '@app/features/soverix_onboarding/Onboarding.module.css';
import {OnboardingApi, onboardingErrorText} from '@app/features/soverix_onboarding/OnboardingApi';
import {onboardingText} from '@app/features/soverix_onboarding/OnboardingMessages';
import {evaluateSelfAssignableRolePick} from '@fluxer/constants/src/SelfAssignableRoleRules';
import type {SoverixOnboardingState} from '@fluxer/schema/src/domains/guild/SoverixOnboardingSchemas';
import {i18n} from '@lingui/core';
import {useLingui} from '@lingui/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useRef, useState} from 'react';

const NO_ROLES: ReadonlySet<string> = new Set();
const NO_IDS: ReadonlyArray<string> = [];

interface OnboardingRolesProps {
	guildId: string;
	/** null: every section. */
	sectionIds: ReadonlyArray<string> | null;
	/** Picked, but the account does not pass the verification level of the community yet. */
	waitingIds?: ReadonlyArray<string>;
	/** Missing in the preview, where nothing is sent. */
	onState?: (state: SoverixOnboardingState | null) => void;
}

/** The self-assignable roles of the community, with the choices the API keeps for later. */
export const OnboardingRoles: React.FC<OnboardingRolesProps> = observer(
	({guildId, sectionIds, waitingIds = NO_IDS, onState}) => {
		useLingui();
		const guild = Guilds.getGuild(guildId);
		const memberRoles = GuildMembers.getMember(guildId, SessionManager.userId)?.roles ?? NO_ROLES;
		/** What the user wants while the API and the gateway have not caught up. */
		const [wanted, setWanted] = useState<ReadonlyMap<string, boolean>>(() => new Map());
		const [errors, setErrors] = useState<ReadonlyMap<string, string>>(() => new Map());
		const queue = useRef<Promise<void>>(Promise.resolve());
		if (!guild) return null;
		const hasRole = (id: string) => wanted.get(id) ?? (memberRoles.has(id) || waitingIds.includes(id));
		const want = (changes: ReadonlyArray<[string, boolean]>) =>
			setWanted((current) => new Map([...current, ...changes]));
		const setError = (sectionId: string, text: string | null) =>
			setErrors((current) => {
				const next = new Map(current);
				if (text === null) next.delete(sectionId);
				else next.set(sectionId, text);
				return next;
			});
		const change = (section: GuildSelfAssignableRoleSection, roleId: string, on: boolean) => {
			// Picking one takes away the other where only one can be held. The API does the same.
			const replaced = on && section.maxRoles === 1 ? section.roles.filter(({id}) => id !== roleId && hasRole(id)) : [];
			const before = [roleId, ...replaced.map(({id}) => id)].map((id): [string, boolean] => [id, hasRole(id)]);
			want([[roleId, on], ...replaced.map(({id}): [string, boolean] => [id, false])]);
			setError(section.id, null);
			// One after the other, so that quick clicks end up as they look.
			queue.current = queue.current.then(async () => {
				try {
					const {state} = await (on ? OnboardingApi.pickRole : OnboardingApi.dropRole)(guildId, roleId);
					onState?.(state);
				} catch (failure) {
					want(before);
					setError(section.id, onboardingErrorText(failure));
				}
			});
		};
		const sections = getVisibleSelfAssignableRoleSections(guild, onState ? memberRoles : NO_ROLES).filter(
			({section}) => sectionIds === null || sectionIds.includes(section.id),
		);
		if (sections.length === 0) {
			return (
				<p className={styles.muted} data-flx="soverix-onboarding.onboarding-roles.nothing">
					{onboardingText('rolesNothing')}
				</p>
			);
		}
		const waitingNames = waitingIds.filter(hasRole).flatMap((id) => guild.roles[id]?.name ?? []);
		return (
			<div className={styles.stack} data-flx="soverix-onboarding.onboarding-roles.sections">
				{sections.map(({section, roles}, index) => (
					<section key={section.id} className={styles.card} data-flx="soverix-onboarding.onboarding-roles.section">
						<SelfAssignableRoleSectionBody
							guildId={guildId}
							sectionReference={formatSectionReference(i18n, index + 1, getSectionName(i18n, guild, section.content))}
							content={section.content}
							roles={roles.filter(({role}) => !role.managed)}
							maxRoles={section.maxRoles}
							requiredRoleCount={section.requiredRoleIds.length}
							requiredRoleNames={section.requiredRoleIds.flatMap((id) => guild.roles[id]?.name ?? [])}
							usable
							pickingBlockedBy={null}
							showGateNote={false}
							error={errors.get(section.id)}
							hasRole={hasRole}
							canPick={(role) =>
								evaluateSelfAssignableRolePick({
									sectionRoleIds: section.roles.map(({id}) => id),
									maxRoles: section.maxRoles,
									roleId: role.id,
									hasRole,
								}).allowed
							}
							onToggle={(id) => change(section, id, !hasRole(id))}
							onRemoveAll={() => {
								for (const {id} of section.roles) if (hasRole(id)) change(section, id, false);
							}}
							data-flx="soverix-onboarding.onboarding-roles.section-body"
						/>
					</section>
				))}
				<p className={styles.muted} role="status" data-flx="soverix-onboarding.onboarding-roles.waiting">
					{waitingNames.length > 0 && `${onboardingText('rolesWaiting')} ${waitingNames.join(', ')}`}
				</p>
			</div>
		);
	},
);
