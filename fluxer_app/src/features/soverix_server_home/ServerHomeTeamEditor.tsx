// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	getOverrideMemberLabel,
	selectOverrideMembers,
} from '@app/features/app/components/dialogs/shared/AddOverrideMemberSearch';
import type {GuildMember} from '@app/features/member/models/GuildMember';
import GuildMembers from '@app/features/member/state/GuildMembers';
import MemberSearch from '@app/features/member/state/MemberSearch';
import styles from '@app/features/soverix_server_home/ServerHome.module.css';
import {type HomeTeamDraft, newHomeTeamMember} from '@app/features/soverix_server_home/ServerHomeDraft';
import {serverHomeText} from '@app/features/soverix_server_home/ServerHomeMessages';
import {PersonAvatar} from '@app/features/soverix_server_home/ServerHomePeople';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Button} from '@app/features/ui/button/Button';
import {Avatar} from '@app/features/ui/components/Avatar';
import {Combobox, type ComboboxOption} from '@app/features/ui/components/form/FormCombobox';
import {Input} from '@app/features/ui/components/form/FormInput';
import {
	SOVERIX_HOME_MAX_TEAM,
	SOVERIX_HOME_TEAM_TITLE_MAX_LENGTH,
} from '@fluxer/constants/src/SoverixServerHomeConstants';
import {useLingui} from '@lingui/react';
import {CaretDownIcon, CaretUpIcon} from '@phosphor-icons/react';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useEffect, useState} from 'react';

const FOUND_LIMIT = 10;
const SEARCH_DEBOUNCE_MS = 300;

interface MemberOption extends ComboboxOption<string | null> {
	member: GuildMember;
}

/** Also finds members whom the client has not loaded yet. */
export function useFoundMembers(guildId: string, query: string, excludedIds: ReadonlySet<string>): Array<GuildMember> {
	const [foundIds, setFoundIds] = useState<Array<string>>([]);
	useEffect(() => {
		const trimmed = query.trim();
		if (!trimmed) {
			setFoundIds([]);
			return;
		}
		const context = MemberSearch.getSearchContext((results) => setFoundIds(results.map(({id}) => id)), FOUND_LIMIT);
		context.beginSearch(trimmed, {guild: guildId});
		const timer = setTimeout(() => {
			if (GuildMembers.isGuildFullyLoaded(guildId)) return;
			void MemberSearch.fetchMembersInBackground(trimmed, [guildId], guildId);
		}, SEARCH_DEBOUNCE_MS);
		return () => {
			clearTimeout(timer);
			context.destroy();
		};
	}, [guildId, query]);
	return selectOverrideMembers({
		cachedMembers: GuildMembers.getMembers(guildId).filter(({user}) => !user.bot),
		workerMemberIds: foundIds,
		resolveMember: (userId) => {
			const member = GuildMembers.getMember(guildId, userId);
			return member && !member.user.bot ? member : null;
		},
		excludedIds,
		guildId,
		query,
		limit: FOUND_LIMIT,
	});
}

interface RowProps {
	guildId: string;
	member: HomeTeamDraft;
	isFirst: boolean;
	isLast: boolean;
	showProblem: boolean;
	disabled: boolean;
	onTitle: (title: string) => void;
	onMove: (step: -1 | 1) => void;
	onRemove: () => void;
}

const TeamRow: React.FC<RowProps> = observer(
	({guildId, member: {person, title}, isFirst, isLast, showProblem, disabled, onTitle, onMove, onRemove}) => {
		const name = person?.name ?? serverHomeText('teamUnavailable');
		return (
			<li className={styles.teamRow} data-flx="soverix-server-home.team-row.item">
				<div className={styles.blockMoves} data-flx="soverix-server-home.team-row.moves">
					<Button
						variant="secondary"
						small
						square
						icon={<CaretUpIcon size={remFromPx(16)} data-flx="soverix-server-home.team-row.up-icon" />}
						aria-label={`${serverHomeText('moveUp')}: ${name}`}
						onClick={() => onMove(-1)}
						disabled={disabled || isFirst}
						data-flx="soverix-server-home.team-row.move-up"
					/>
					<Button
						variant="secondary"
						small
						square
						icon={<CaretDownIcon size={remFromPx(16)} data-flx="soverix-server-home.team-row.down-icon" />}
						aria-label={`${serverHomeText('moveDown')}: ${name}`}
						onClick={() => onMove(1)}
						disabled={disabled || isLast}
						data-flx="soverix-server-home.team-row.move-down"
					/>
				</div>
				<div className={styles.teamRowPerson} data-flx="soverix-server-home.team-row.person">
					{person && (
						<PersonAvatar person={person} size={32} guildId={guildId} data-flx="soverix-server-home.team-row.avatar" />
					)}
					<span
						className={person ? styles.teamRowName : styles.muted}
						dir="auto"
						data-flx="soverix-server-home.team-row.name"
					>
						{name}
					</span>
				</div>
				<div className={styles.teamRowTitle} data-flx="soverix-server-home.team-row.title-cell">
					<Input
						aria-label={`${serverHomeText('teamMemberTitle')}: ${name}`}
						placeholder={serverHomeText('teamMemberTitleExample')}
						value={title}
						maxLength={SOVERIX_HOME_TEAM_TITLE_MAX_LENGTH}
						onChange={(event) => onTitle(event.target.value)}
						error={showProblem && !title.trim() ? serverHomeText('teamTitleMissing') : undefined}
						disabled={disabled}
						data-flx="soverix-server-home.team-row.title"
					/>
				</div>
				<Button
					variant="secondary"
					small
					fitContent
					aria-label={`${serverHomeText('teamRemove')}: ${name}`}
					onClick={onRemove}
					disabled={disabled}
					data-flx="soverix-server-home.team-row.remove"
				>
					{serverHomeText('teamRemove')}
				</Button>
			</li>
		);
	},
);

interface ServerHomeTeamEditorProps {
	guildId: string;
	team: ReadonlyArray<HomeTeamDraft>;
	showProblems: boolean;
	disabled: boolean;
	onChange: (team: ReadonlyArray<HomeTeamDraft>) => void;
}

export const ServerHomeTeamEditor: React.FC<ServerHomeTeamEditorProps> = observer(
	({guildId, team, showProblems, disabled, onChange}) => {
		useLingui();
		const [query, setQuery] = useState('');
		const found = useFoundMembers(guildId, query, new Set(team.flatMap(({person}) => person?.id ?? [])));
		const options: Array<MemberOption> = found.map((member) => ({
			value: member.user.id,
			label: getOverrideMemberLabel(member, guildId),
			member,
		}));
		const move = (index: number, step: -1 | 1) => {
			const next = [...team];
			[next[index], next[index + step]] = [next[index + step]!, next[index]!];
			onChange(next);
		};
		return (
			<>
				{team.length > 0 && (
					<ol className={styles.plainList} data-flx="soverix-server-home.server-home-team-editor.list">
						{team.map((member, index) => (
							<TeamRow
								key={member.key}
								guildId={guildId}
								member={member}
								isFirst={index === 0}
								isLast={index === team.length - 1}
								showProblem={showProblems}
								disabled={disabled}
								onTitle={(title) => onChange(team.map((other) => (other === member ? {...other, title} : other)))}
								onMove={(step) => move(index, step)}
								onRemove={() => onChange(team.filter((other) => other !== member))}
								data-flx="soverix-server-home.server-home-team-editor.row"
							/>
						))}
					</ol>
				)}
				<Combobox<string | null, MemberOption>
					label={serverHomeText('teamAdd')}
					description={serverHomeText('teamAddHint', {max: SOVERIX_HOME_MAX_TEAM})}
					value={null}
					options={options}
					onChange={(userId) => {
						const option = options.find(({value}) => value === userId);
						if (!option) return;
						const {user} = option.member;
						onChange([...team, newHomeTeamMember({id: user.id, name: option.label, user})]);
						setQuery('');
					}}
					onInputValueChange={setQuery}
					filterOption={() => true}
					placeholder={serverHomeText('teamSearch')}
					disabled={disabled || team.length >= SOVERIX_HOME_MAX_TEAM}
					renderOption={(option) => (
						<span className={styles.teamOption} data-flx="soverix-server-home.server-home-team-editor.option">
							<Avatar
								user={option.member.user}
								size={24}
								guildId={guildId}
								data-flx="soverix-server-home.server-home-team-editor.option-avatar"
							/>
							<span className={styles.teamRowName} data-flx="soverix-server-home.server-home-team-editor.option-label">
								{option.label}
							</span>
						</span>
					)}
					data-flx="soverix-server-home.server-home-team-editor.search"
				/>
			</>
		);
	},
);
