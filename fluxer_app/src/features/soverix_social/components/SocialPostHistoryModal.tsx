// SPDX-License-Identifier: AGPL-3.0-or-later

import * as Modal from '@app/features/app/components/dialogs/Modal';
import {SafeMarkdown} from '@app/features/messaging/components/markdown';
import {MarkdownContext} from '@app/features/messaging/components/markdown/renderers/RendererTypes';
import {SocialApi, type SocialPostVersion} from '@app/features/soverix_social/api/SocialApi';
import {SocialMediaGrid} from '@app/features/soverix_social/components/SocialMediaGrid';
import styles from '@app/features/soverix_social/components/SocialPage.module.css';
import {
	describeSocialError,
	formatAbsolute,
	formatRelative,
} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import markupStyles from '@app/features/theme/styles/Markup.module.css';
import {Spinner} from '@app/features/ui/components/Spinner';
import {useLingui} from '@lingui/react/macro';
import clsx from 'clsx';
import {observer} from 'mobx-react-lite';
import {useEffect, useState} from 'react';

const VersionEntry = ({version}: {version: SocialPostVersion}) => {
	const {i18n} = useLingui();
	let badge: typeof S.historyCurrent | null = null;
	if (version.current) badge = S.historyCurrent;
	else if (version.version === 1) badge = S.historyOriginal;
	return (
		<section className={styles.historyVersion} data-flx="soverix-social.social-post-history.version">
			<header className={styles.historyMeta} data-flx="soverix-social.social-post-history.version-meta">
				<span className={styles.userName} data-flx="soverix-social.social-post-history.version-number">
					{i18n._(S.historyVersion, {version: version.version})}
				</span>
				{badge && (
					<span className={styles.versionBadge} data-flx="soverix-social.social-post-history.version-badge">
						{i18n._(badge)}
					</span>
				)}
				<time
					className={styles.muted}
					dateTime={version.written_at}
					title={formatAbsolute(i18n.locale, version.written_at)}
					data-flx="soverix-social.social-post-history.time"
				>
					{formatRelative(i18n.locale, version.written_at)}
				</time>
			</header>
			{version.body.length > 0 ? (
				<div
					className={clsx(markupStyles.markup, styles.postBody)}
					data-flx="soverix-social.social-post-history.post-body"
				>
					<SafeMarkdown
						content={version.body}
						options={{context: MarkdownContext.STANDARD_WITHOUT_JUMBO}}
						data-flx="soverix-social.social-post-history.safe-markdown"
					/>
				</div>
			) : (
				<span className={styles.muted} data-flx="soverix-social.social-post-history.empty-body">
					{i18n._(S.historyEmptyBody)}
				</span>
			)}
			<SocialMediaGrid media={version.media} data-flx="soverix-social.social-post-history.social-media-grid" />
			{version.poll && (
				<div className={styles.historyPoll} data-flx="soverix-social.social-post-history.poll">
					<span className={styles.muted} data-flx="soverix-social.social-post-history.poll-title">
						{i18n._(S.pollTitle)}
					</span>
					<ul className={styles.historyPollOptions} data-flx="soverix-social.social-post-history.poll-options">
						{version.poll.options.map((option) => (
							<li key={option.id} data-flx="soverix-social.social-post-history.poll-option">
								{option.label}
							</li>
						))}
					</ul>
				</div>
			)}
		</section>
	);
};

/** Every version of a post, newest first (GET /posts/{id}/revisions). */
export const SocialPostHistoryModal = observer(({postId}: {postId: string}) => {
	const {i18n} = useLingui();
	const [versions, setVersions] = useState<ReadonlyArray<SocialPostVersion> | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		SocialApi.revisions(postId)
			.then((result) => {
				if (!cancelled) setVersions(result.versions);
			})
			.catch((reason: unknown) => {
				if (cancelled) return;
				setError(describeSocialError(i18n, reason));
			});
		return () => {
			cancelled = true;
		};
	}, [postId, i18n]);

	return (
		<Modal.Root size="medium" centered data-flx="soverix-social.social-post-history.modal-root">
			<Modal.Header title={i18n._(S.historyTitle)} data-flx="soverix-social.social-post-history.modal-header" />
			<Modal.Content data-flx="soverix-social.social-post-history.modal-content">
				<div className={styles.history} data-flx="soverix-social.social-post-history.history">
					{error !== null && (
						<span className={styles.muted} data-flx="soverix-social.social-post-history.error">
							{error}
						</span>
					)}
					{versions === null && error === null && (
						<div className={styles.centered} data-flx="soverix-social.social-post-history.loading">
							<Spinner data-flx="soverix-social.social-post-history.spinner" />
						</div>
					)}
					{versions?.map((version) => (
						<VersionEntry
							key={version.version}
							version={version}
							data-flx="soverix-social.social-post-history.version-entry"
						/>
					))}
				</div>
			</Modal.Content>
			<Modal.DismissFooter label={i18n._(S.close)} data-flx="soverix-social.social-post-history.dismiss-footer" />
		</Modal.Root>
	);
});
