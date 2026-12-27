// SPDX-License-Identifier: AGPL-3.0-or-later

import Channels from '@app/features/channel/state/Channels';
import {goToMessage} from '@app/features/messaging/utils/MessageNavigator';
import styles from '@app/features/soverix_automation/Automation.module.css';
import {AutomationApi, automationErrorText} from '@app/features/soverix_automation/AutomationApi';
import {automationText} from '@app/features/soverix_automation/AutomationMessages';
import {caseEditModal, caseTitle, caseVoidModal} from '@app/features/soverix_automation/CaseForms';
import {CaseQuote} from '@app/features/soverix_automation/CaseQuote';
import {durationText} from '@app/features/soverix_automation/WordFilterDuration';
import {WordFilterChips} from '@app/features/soverix_automation/WordFilterList';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Spinner} from '@app/features/ui/components/Spinner';
import {getFormattedDateTime} from '@app/features/user/utils/DateFormatting';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import {formatUserTag} from '@app/features/user/utils/UserTagUtils';
import {
	SOVERIX_CASE_ESCALATION_RULE,
	SOVERIX_CASE_KINDS,
	type SoverixCaseKind,
} from '@fluxer/constants/src/SoverixCaseConstants';
import {SOVERIX_PROTECTION_RULES} from '@fluxer/constants/src/SoverixProtectionConstants';
import type {SoverixCase, SoverixCasePerson} from '@fluxer/schema/src/domains/guild/SoverixCaseSchemas';
import {useLingui} from '@lingui/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useRef, useState} from 'react';

const DAY_MS = 86_400_000;
const PERIODS = [1, 7, 30] as const;
type Period = (typeof PERIODS)[number];

export function casePersonName({user}: SoverixCasePerson): string {
	if (!user) return automationText('casesDeletedUser');
	return `${NicknameUtils.getDisplayName(user)} (${NicknameUtils.formatTagForStreamerMode(formatUserTag(user))})`;
}

function ruleText(rule: string): string {
	if (rule === SOVERIX_CASE_ESCALATION_RULE) return automationText('casesRuleEscalation');
	const known = SOVERIX_PROTECTION_RULES.find((name) => name === rule);
	return known ? automationText(`protectionRule_${known}`) : rule;
}

/** Everything about a case but its number, its kind and the member. */
function caseLines(entry: SoverixCase): Array<string> {
	const {kind, source, actor, rule, channel_id: channelId, text, amount, until} = entry;
	const line = (key: Parameters<typeof automationText>[0], value: string | null) =>
		value === null ? [] : [`${automationText(key)} ${value}`];
	const by = ({by: person, at}: NonNullable<SoverixCase['edited']>) =>
		`${casePersonName(person)}, ${getFormattedDateTime(at)}`;
	const channel = channelId && (Channels.getChannel(channelId)?.name ?? automationText('wordsUnknown'));
	const isReset = kind === 'reset';
	return [
		...(actor || source === 'moderator'
			? line('casesActor', actor ? casePersonName(actor) : automationText('casesDeletedUser'))
			: [automationText(`casesSource_${source}`)]),
		...line('casesRule', rule && ruleText(rule)),
		...line('casesChannel', channel && `#${channel}`),
		...(kind === 'note' ? [text ?? ''] : line('casesReason', text)),
		...(amount === null
			? []
			: line(isReset ? 'casesCleared' : 'casesLength', isReset ? `${amount}` : durationText(amount))),
		...line('casesUntil', until && getFormattedDateTime(until)),
		...(kind === 'warning' && !entry.counts ? [automationText('casesNotCounted')] : []),
		...line('casesNotice', entry.notice && automationText(`casesNotice_${entry.notice}`)),
		...(entry.edited ? line('casesEditedBy', by(entry.edited)) : []),
		...(entry.voided ? line('casesVoidedBy', by(entry.voided)) : []),
	];
}

interface CaseListProps {
	guildId: string;
	/** Only the cases of this member. Without it, those of the whole community, with more filters. */
	userId?: string;
	/** Something was voided or edited. */
	onChange?: () => void;
}

/** The newest first. To load it again after a change elsewhere, give it another key. */
export const CaseList: React.FC<CaseListProps> = observer(({guildId, userId, onChange}) => {
	useLingui();
	const [kind, setKind] = useState<SoverixCaseKind | null>(null);
	const [period, setPeriod] = useState<Period | null>(null);
	const [member, setMember] = useState<SoverixCasePerson | null>(null);
	const [actor, setActor] = useState<SoverixCasePerson | null>(null);
	const [cases, setCases] = useState<ReadonlyArray<SoverixCase> | null>(null);
	const [next, setNext] = useState<number | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	// Only the answer to the last question counts.
	const question = useRef(0);
	const memberId = userId ?? member?.user_id;
	const actorId = actor?.user_id;
	const load = useCallback(
		async (before: number | null) => {
			const current = ++question.current;
			setLoading(true);
			try {
				const page = await AutomationApi.cases(guildId, {
					before: before ?? undefined,
					user_id: memberId,
					actor_id: actorId,
					kind: kind ?? undefined,
					from: period === null ? undefined : new Date(Date.now() - period * DAY_MS).toISOString(),
				});
				if (question.current !== current) return;
				setCases((shown) => (before === null ? page.cases : [...(shown ?? []), ...page.cases]));
				setNext(page.next);
				setError(null);
			} catch (failure) {
				if (question.current === current) setError(automationErrorText(failure));
			} finally {
				if (question.current === current) setLoading(false);
			}
		},
		[guildId, memberId, actorId, kind, period],
	);
	useEffect(() => {
		void load(null);
		return () => {
			question.current++;
		};
	}, [load]);
	const changed = () => {
		void load(null);
		onChange?.();
	};
	const chips = [
		...(member ? [{id: 'member', label: `${automationText('casesMember')} ${casePersonName(member)}`}] : []),
		...(actor ? [{id: 'actor', label: `${automationText('casesActor')} ${casePersonName(actor)}`}] : []),
	];
	return (
		<div className={styles.section} data-flx="soverix-automation.case-list.section">
			<div className={styles.wordRow} data-flx="soverix-automation.case-list.filters">
				<div data-flx="soverix-automation.case-list.kind-field">
					<Combobox<string | null>
						label={automationText('casesFilterKind')}
						value={kind}
						options={[
							{value: null, label: automationText('casesFilterAll')},
							...SOVERIX_CASE_KINDS.map((name) => ({value: name, label: automationText(`casesKind_${name}`)})),
						]}
						onChange={(value) => setKind(value as SoverixCaseKind | null)}
						isSearchable={false}
						data-flx="soverix-automation.case-list.kind"
					/>
				</div>
				<div data-flx="soverix-automation.case-list.period-field">
					<Combobox<number | null>
						label={automationText('casesFilterTime')}
						value={period}
						options={[
							{value: null, label: automationText('casesFilterAll')},
							...PERIODS.map((days) => ({value: days, label: automationText(`casesFilterTime_${days}`)})),
						]}
						onChange={(value) => setPeriod(value as Period | null)}
						isSearchable={false}
						data-flx="soverix-automation.case-list.period"
					/>
				</div>
			</div>
			<WordFilterChips
				items={chips}
				disabled={false}
				onRemove={(id) => (id === 'member' ? setMember(null) : setActor(null))}
				data-flx="soverix-automation.case-list.chips"
			/>
			{error && (
				<div className={styles.error} role="alert" data-flx="soverix-automation.case-list.error">
					{error}
				</div>
			)}
			{!cases && !error && <Spinner data-flx="soverix-automation.case-list.spinner" />}
			{cases?.length === 0 && next === null && (
				<div role="status" data-flx="soverix-automation.case-list.empty">
					{automationText('casesListEmpty')}
				</div>
			)}
			{cases?.map((entry) => {
				const name = casePersonName(entry.member);
				const act = (
					key: 'casesEdit' | 'casesVoid' | 'casesOpenMessage' | 'casesFilterMember' | 'casesFilterActor',
					onClick: () => void,
				) => (
					<Button
						key={key}
						variant="secondary"
						small
						fitContent
						disabled={loading}
						aria-label={`${automationText(key)}: ${caseTitle(entry)}`}
						onClick={onClick}
						data-flx="soverix-automation.case-list.action"
					>
						{automationText(key)}
					</Button>
				);
				return (
					<article
						key={entry.number}
						className={clsx(styles.case, entry.voided && styles.caseVoided)}
						data-flx="soverix-automation.case-list.case"
					>
						<div className={styles.cardHeader} data-flx="soverix-automation.case-list.case-header">
							<strong data-flx="soverix-automation.case-list.case-title">{caseTitle(entry)}</strong>
							<span className={styles.muted} data-flx="soverix-automation.case-list.case-time">
								{getFormattedDateTime(entry.created_at)}
							</span>
						</div>
						{userId === undefined && (
							<div data-flx="soverix-automation.case-list.case-member">{`${automationText('casesMember')} ${name}`}</div>
						)}
						{caseLines(entry).map((line, index) => (
							// Two lines can be the same, and they never move.
							<div key={index} className={styles.caseLine} data-flx="soverix-automation.case-list.case-line">
								{line}
							</div>
						))}
						{entry.quote && <CaseQuote quote={entry.quote} data-flx="soverix-automation.case-list.case-quote" />}
						{entry.quote_hidden && (
							<div className={styles.muted} data-flx="soverix-automation.case-list.case-quote-hidden">
								{automationText('casesQuoteHidden')}
							</div>
						)}
						<div className={styles.row} data-flx="soverix-automation.case-list.case-actions">
							{/* Not in the settings: leaving them would lose what is not saved. */}
							{userId !== undefined &&
								entry.channel_id &&
								entry.message_id &&
								act('casesOpenMessage', () => {
									ModalCommands.popAll();
									goToMessage(entry.channel_id!, entry.message_id!);
								})}
							{entry.editable &&
								act('casesEdit', () => ModalCommands.push(caseEditModal(guildId, entry, name, changed)))}
							{entry.voidable &&
								act('casesVoid', () => ModalCommands.push(caseVoidModal(guildId, entry, name, changed)))}
							{userId === undefined && !member && act('casesFilterMember', () => setMember(entry.member))}
							{entry.actor?.user && !actor && act('casesFilterActor', () => setActor(entry.actor))}
						</div>
					</article>
				);
			})}
			{next !== null && (
				<Button
					variant="secondary"
					small
					fitContent
					onClick={() => void load(next)}
					submitting={loading}
					data-flx="soverix-automation.case-list.more"
				>
					{automationText('casesListMore')}
				</Button>
			)}
		</div>
	);
});
