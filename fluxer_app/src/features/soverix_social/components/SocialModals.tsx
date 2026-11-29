// SPDX-License-Identifier: AGPL-3.0-or-later

import * as Modal from '@app/features/app/components/dialogs/Modal';
import {
	SocialApi,
	type SocialBanDuration,
	type SocialReportReason,
	type SocialUserPermissions,
} from '@app/features/soverix_social/api/SocialApi';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {describeBan, describeSocialError, SocialUserName} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {SocialFeed} from '@app/features/soverix_social/state/SocialFeed';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import {Combobox} from '@app/features/ui/components/form/FormCombobox';
import {Switch} from '@app/features/ui/components/form/FormSwitch';
import {Spinner} from '@app/features/ui/components/Spinner';
import Users from '@app/features/user/state/Users';
import * as NicknameUtils from '@app/features/user/utils/NicknameUtils';
import {useLingui} from '@lingui/react/macro';
import {observer} from 'mobx-react-lite';
import {useEffect, useState} from 'react';

const REPORT_NOTE_MAX_LENGTH = 500;
const MOD_REASON_MAX_LENGTH = 500;

export const REPORT_REASONS: ReadonlyArray<{value: SocialReportReason; label: typeof S.reportReasonSpam}> = [
	{value: 'nsfw', label: S.reportReasonNsfw},
	{value: 'spam', label: S.reportReasonSpam},
	{value: 'harassment', label: S.reportReasonHarassment},
	{value: 'other', label: S.reportReasonOther},
];

const BAN_DURATIONS: ReadonlyArray<{value: SocialBanDuration; label: typeof S.modBan30d}> = [
	{value: '1d', label: S.pollDuration1d},
	{value: '7d', label: S.pollDuration7d},
	{value: '30d', label: S.modBan30d},
	{value: 'permanent', label: S.modBanPermanent},
];

/** Reporting a post or a comment (SOVERIX-SOCIAL-SPEC.md, "Jelentés"): NSFW, spam, harassment, other. */
const SocialReportModal = observer(({targetType, targetId}: {targetType: 'post' | 'comment'; targetId: string}) => {
	const {i18n} = useLingui();
	const [reason, setReason] = useState<SocialReportReason | null>(null);
	const [note, setNote] = useState('');
	const [sending, setSending] = useState(false);
	const needsNote = reason === 'other' && note.trim().length === 0;

	const send = async () => {
		if (reason === null || needsNote) return;
		setSending(true);
		try {
			await SocialApi.report({target_type: targetType, target_id: targetId, reason, note: note.trim() || null});
			ToastCommands.success(i18n._(S.reportThanks));
			ModalCommands.pop();
		} catch (error) {
			ToastCommands.error(describeSocialError(i18n, error, {maxLength: REPORT_NOTE_MAX_LENGTH}));
		} finally {
			setSending(false);
		}
	};

	return (
		<Modal.Root size="small" centered data-flx="soverix-social.social-report-modal.modal-root">
			<Modal.Header
				title={i18n._(targetType === 'post' ? S.reportTitlePost : S.reportTitleComment)}
				data-flx="soverix-social.social-report-modal.modal-header"
			/>
			<Modal.Content data-flx="soverix-social.social-report-modal.modal-content">
				<div className={styles.modalForm} role="radiogroup" data-flx="soverix-social.social-report-modal.form">
					{REPORT_REASONS.map((entry) => (
						<label
							key={entry.value}
							className={styles.checkboxLabel}
							data-flx="soverix-social.social-report-modal.reason"
						>
							<input
								type="radio"
								name="soverix-social-report-reason"
								checked={reason === entry.value}
								onChange={() => setReason(entry.value)}
								data-flx="soverix-social.social-report-modal.input.reason"
							/>
							{i18n._(entry.label)}
						</label>
					))}
					<textarea
						className={styles.textarea}
						rows={3}
						maxLength={REPORT_NOTE_MAX_LENGTH}
						value={note}
						onChange={(event) => setNote(event.target.value)}
						placeholder={i18n._(reason === 'other' ? S.reportNoteRequired : S.reportNote)}
						aria-label={i18n._(reason === 'other' ? S.reportNoteRequired : S.reportNote)}
						data-flx="soverix-social.social-report-modal.textarea.note"
					/>
				</div>
			</Modal.Content>
			<Modal.Footer data-flx="soverix-social.social-report-modal.modal-footer">
				<Button
					variant="secondary"
					onClick={() => ModalCommands.pop()}
					data-flx="soverix-social.social-report-modal.button.cancel"
				>
					{i18n._(S.cancel)}
				</Button>
				<Button
					variant="danger"
					disabled={reason === null || needsNote}
					submitting={sending}
					onClick={() => void send()}
					data-flx="soverix-social.social-report-modal.button.send"
				>
					{i18n._(S.reportSend)}
				</Button>
			</Modal.Footer>
		</Modal.Root>
	);
});

export function openReportModal(targetType: 'post' | 'comment', targetId: string): void {
	ModalCommands.push(
		modal(() => (
			<SocialReportModal
				targetType={targetType}
				targetId={targetId}
				data-flx="soverix-social.open-report-modal.social-report-modal"
			/>
		)),
	);
}

/**
 * Admin: a user's Social rights. Everyone posting on or off, a posting ban with a reason the user
 * sees (1/7/30 days or permanent), lifting it. Every change is logged on the service.
 */
const SocialModUserModal = observer(
	({userId, onChanged}: {userId: string; onChanged?: (permissions: SocialUserPermissions) => void}) => {
		const {i18n} = useLingui();
		const [permissions, setPermissions] = useState<SocialUserPermissions | null>(null);
		const [error, setError] = useState<string | null>(null);
		const [duration, setDuration] = useState<SocialBanDuration>('7d');
		const [reason, setReason] = useState('');
		const [busy, setBusy] = useState(false);
		const [demote, setDemote] = useState(true);
		const user = Users.getUser(userId);
		const viewerIsOwner = SocialFeed.me?.is_owner === true;
		// The service enforces it; the window only explains it: owners cannot be banned, admins only by owners.
		let banLocked: string | null = null;
		if (permissions?.role === 'owner') banLocked = i18n._(S.errorCannotBanOwner);
		else if (permissions?.role === 'admin' && !viewerIsOwner) banLocked = i18n._(S.errorAdminBanRequiresOwner);
		const name = user ? NicknameUtils.getDisplayName(user) : userId;

		useEffect(() => {
			let cancelled = false;
			SocialApi.mod
				.user(userId)
				.then((result) => {
					if (!cancelled) setPermissions(result);
				})
				.catch((reason_: unknown) => {
					if (!cancelled) setError(describeSocialError(i18n, reason_));
				});
			return () => {
				cancelled = true;
			};
		}, [userId, i18n]);

		const update = async (change: Parameters<typeof SocialApi.mod.updateUser>[1]) => {
			setBusy(true);
			try {
				const result = await SocialApi.mod.updateUser(userId, change);
				setPermissions(result);
				setReason('');
				onChanged?.(result);
				ToastCommands.success(i18n._(S.modSaved));
			} catch (reason_) {
				ToastCommands.error(describeSocialError(i18n, reason_, {maxLength: MOD_REASON_MAX_LENGTH}));
			} finally {
				setBusy(false);
			}
		};

		return (
			<Modal.Root size="small" centered data-flx="soverix-social.social-mod-user-modal.modal-root">
				<Modal.Header
					title={i18n._(S.modUserTitle, {name})}
					data-flx="soverix-social.social-mod-user-modal.modal-header"
				/>
				<Modal.Content data-flx="soverix-social.social-mod-user-modal.modal-content">
					{error !== null && (
						<span className={styles.muted} data-flx="soverix-social.social-mod-user-modal.error">
							{error}
						</span>
					)}
					{permissions === null && error === null && (
						<Spinner data-flx="soverix-social.social-mod-user-modal.spinner" />
					)}
					{permissions !== null && (
						<div className={styles.modalForm} data-flx="soverix-social.social-mod-user-modal.form">
							<span className={styles.muted} data-flx="soverix-social.social-mod-user-modal.user-id">
								<SocialUserName userId={userId} data-flx="soverix-social.social-mod-user-modal.social-user-name" />
								<span data-flx="soverix-social.social-mod-user-modal.user-id-text">{` · ${userId}`}</span>
								{permissions.role === 'owner' && (
									<span className={styles.roleTag} data-flx="soverix-social.social-mod-user-modal.role-owner">
										{i18n._(S.roleOwner)}
									</span>
								)}
								{permissions.role === 'admin' && (
									<span className={styles.roleTag} data-flx="soverix-social.social-mod-user-modal.role-admin">
										{i18n._(S.roleAdmin)}
									</span>
								)}
							</span>
							<Switch
								label={i18n._(S.modCanPostPublic)}
								value={permissions.can_post_public}
								disabled={busy}
								onChange={(value) =>
									void update(value ? {can_post_public: true} : {can_post_public: false, demote_public_posts: demote})
								}
								data-flx="soverix-social.social-mod-user-modal.switch.public"
							/>
							{permissions.can_post_public && permissions.role === 'user' && (
								<Switch
									label={i18n._(S.modDemotePublic)}
									value={demote}
									disabled={busy}
									onChange={setDemote}
									compact
									data-flx="soverix-social.social-mod-user-modal.switch.demote"
								/>
							)}
							<h4 className={styles.modalSection} data-flx="soverix-social.social-mod-user-modal.ban-title">
								{i18n._(S.modBanSection)}
							</h4>
							{banLocked !== null && (
								<>
									{permissions.posting_ban !== null && (
										<span
											className={styles.counterOver}
											data-flx="soverix-social.social-mod-user-modal.locked-ban-state"
										>
											{describeBan(i18n, permissions.posting_ban, true)}
										</span>
									)}
									<span className={styles.muted} data-flx="soverix-social.social-mod-user-modal.ban-locked">
										{banLocked}
									</span>
								</>
							)}
							{banLocked === null && permissions.posting_ban !== null && (
								<>
									<span className={styles.counterOver} data-flx="soverix-social.social-mod-user-modal.ban-state">
										{describeBan(i18n, permissions.posting_ban, true)}
									</span>
									<Button
										small
										fitContent
										variant="secondary"
										submitting={busy}
										onClick={() => void update({ban: null})}
										data-flx="soverix-social.social-mod-user-modal.button.unban"
									>
										{i18n._(S.modUnban)}
									</Button>
								</>
							)}
							{banLocked === null && permissions.posting_ban === null && (
								<>
									<span className={styles.muted} data-flx="soverix-social.social-mod-user-modal.not-banned">
										{i18n._(S.modNotBanned)}
									</span>
									<Combobox
										label={i18n._(S.modBanDuration)}
										value={duration}
										options={BAN_DURATIONS.map((entry) => ({value: entry.value, label: i18n._(entry.label)}))}
										onChange={(value) => setDuration(value as SocialBanDuration)}
										data-flx="soverix-social.social-mod-user-modal.combobox.duration"
									/>
									<textarea
										className={styles.textarea}
										rows={2}
										maxLength={MOD_REASON_MAX_LENGTH}
										value={reason}
										onChange={(event) => setReason(event.target.value)}
										placeholder={i18n._(S.modBanReason)}
										aria-label={i18n._(S.modBanReason)}
										data-flx="soverix-social.social-mod-user-modal.textarea.reason"
									/>
									<Button
										small
										fitContent
										variant="danger"
										disabled={reason.trim().length === 0}
										submitting={busy}
										onClick={() => void update({ban: {duration, reason: reason.trim()}})}
										data-flx="soverix-social.social-mod-user-modal.button.ban"
									>
										{i18n._(S.modBanApply)}
									</Button>
								</>
							)}
						</div>
					)}
				</Modal.Content>
				<Modal.DismissFooter label={i18n._(S.close)} data-flx="soverix-social.social-mod-user-modal.dismiss-footer" />
			</Modal.Root>
		);
	},
);

export function openModUserModal(userId: string, onChanged?: (permissions: SocialUserPermissions) => void): void {
	ModalCommands.push(
		modal(() => (
			<SocialModUserModal
				userId={userId}
				onChanged={onChanged}
				data-flx="soverix-social.open-mod-user-modal.social-mod-user-modal"
			/>
		)),
	);
}
