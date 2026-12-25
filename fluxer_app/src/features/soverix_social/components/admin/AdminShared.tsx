// SPDX-License-Identifier: AGPL-3.0-or-later

import styles from '@app/features/soverix_social/components/admin/SocialAdmin.module.css';
import {
	describeSocialError,
	formatAbsolute,
	formatRelative,
	openSocialWall,
	SocialAvatar,
	SocialUserName,
} from '@app/features/soverix_social/components/SocialShared';
import {S} from '@app/features/soverix_social/i18n/SocialMessages';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {Spinner} from '@app/features/ui/components/Spinner';
import {useLingui} from '@lingui/react/macro';
import type {Icon} from '@phosphor-icons/react';
import clsx from 'clsx';
import type React from 'react';
import {useCallback, useEffect, useState} from 'react';

/** The admin views live in the Social admin modal: a user link closes it before opening the wall. */
export function openWallFromAdmin(userId: string): void {
	ModalCommands.pop();
	openSocialWall(userId);
}

export const UserChip = ({userId, size = 20}: {userId: string; size?: number}) => {
	const {i18n} = useLingui();
	return (
		<button
			type="button"
			className={styles.userChip}
			onClick={() => openWallFromAdmin(userId)}
			title={i18n._(S.showPosts)}
			data-flx="soverix-social.admin.user-chip"
		>
			<SocialAvatar userId={userId} size={size} data-flx="soverix-social.admin.user-chip.avatar" />
			<span className={styles.userChipName} data-flx="soverix-social.admin.user-chip.name">
				<SocialUserName userId={userId} data-flx="soverix-social.admin.user-chip.social-user-name" />
			</span>
		</button>
	);
};

export type TagTone = 'neutral' | 'danger' | 'warning' | 'idle' | 'brand';

const TONE_CLASS: Record<TagTone, string | undefined> = {
	neutral: undefined,
	danger: styles.tagDanger,
	warning: styles.tagWarning,
	idle: styles.tagIdle,
	brand: styles.tagBrand,
};

export const Tag = ({
	tone = 'neutral',
	icon: IconComponent,
	children,
}: {
	tone?: TagTone;
	icon?: Icon;
	children: React.ReactNode;
}) => (
	<span className={clsx(styles.tag, TONE_CLASS[tone])} data-flx="soverix-social.admin.tag">
		{IconComponent && <IconComponent size={remFromPx(12)} weight="bold" data-flx="soverix-social.admin.tag.icon" />}
		{children}
	</span>
);

export const EmptyState = ({icon: IconComponent, title, hint}: {icon: Icon; title: string; hint?: string}) => (
	<div className={styles.empty} data-flx="soverix-social.admin.empty">
		<IconComponent className={styles.emptyIcon} weight="duotone" data-flx="soverix-social.admin.empty.icon" />
		<p className={styles.emptyTitle} data-flx="soverix-social.admin.empty.title">
			{title}
		</p>
		{hint && (
			<span className={styles.muted} data-flx="soverix-social.admin.empty.hint">
				{hint}
			</span>
		)}
	</div>
);

/** Relative time, the exact date on hover. */
export const TimeAgo = ({iso, className}: {iso: string; className?: string}) => {
	const {i18n} = useLingui();
	return (
		<time
			className={className ?? styles.muted}
			dateTime={iso}
			title={formatAbsolute(i18n.locale, iso)}
			data-flx="soverix-social.admin.time-ago"
		>
			{formatRelative(i18n.locale, iso)}
		</time>
	);
};

export const ErrorLine = ({error}: {error: unknown}) => {
	const {i18n} = useLingui();
	return (
		<span className={styles.muted} role="alert" data-flx="soverix-social.admin.error-line">
			{describeSocialError(i18n, error)}
		</span>
	);
};

export const Loading = () => (
	<div className={styles.more} data-flx="soverix-social.admin.loading">
		<Spinner data-flx="soverix-social.admin.loading.spinner" />
	</div>
);

export interface Paged<T> {
	readonly items: ReadonlyArray<T> | null;
	readonly next: string | null;
	readonly loading: boolean;
	readonly error: unknown;
	reload(): Promise<void>;
	more(): void;
}

/** Pages of a list with a `before` cursor; reloads when `load` changes (new filters). */
export function usePaged<T>(
	load: (before: string | null) => Promise<{items: ReadonlyArray<T>; next: string | null}>,
): Paged<T> {
	const [items, setItems] = useState<ReadonlyArray<T> | null>(null);
	const [next, setNext] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<unknown>(null);
	const fetchPage = useCallback(
		async (before: string | null) => {
			setLoading(true);
			setError(null);
			try {
				const page = await load(before);
				setItems((current) => (before === null ? page.items : [...(current ?? []), ...page.items]));
				setNext(page.next);
			} catch (reason) {
				setError(reason);
			} finally {
				setLoading(false);
			}
		},
		[load],
	);
	useEffect(() => {
		setItems(null);
		void fetchPage(null);
	}, [fetchPage]);
	return {
		items,
		next,
		loading,
		error,
		reload: () => fetchPage(null),
		more: () => {
			if (next !== null) void fetchPage(next);
		},
	};
}

export function PagedState<T>({paged}: {paged: Paged<T>}) {
	const {i18n} = useLingui();
	return (
		<>
			{paged.error !== null && <ErrorLine error={paged.error} data-flx="soverix-social.admin.paged-state.error" />}
			{paged.loading && paged.items === null && <Loading data-flx="soverix-social.admin.paged-state.loading" />}
			{paged.next !== null && paged.items !== null && (
				<div className={styles.more} data-flx="soverix-social.admin.paged-state.more">
					<Button
						small
						fitContent
						variant="secondary"
						submitting={paged.loading}
						onClick={paged.more}
						data-flx="soverix-social.admin.paged-state.button.more"
					>
						{i18n._(S.feedLoadMore)}
					</Button>
				</div>
			)}
		</>
	);
}
