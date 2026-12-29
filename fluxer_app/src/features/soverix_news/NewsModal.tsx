// SPDX-License-Identifier: AGPL-3.0-or-later

import * as Modal from '@app/features/app/components/dialogs/Modal';
import {Logger} from '@app/features/platform/utils/AppLogger';
import News from '@app/features/soverix_news/News';
import styles from '@app/features/soverix_news/News.module.css';
import {NewsApi} from '@app/features/soverix_news/NewsApi';
import {NewsAutoShowSwitch} from '@app/features/soverix_news/NewsAutoShow';
import {NewsEntry} from '@app/features/soverix_news/NewsEntry';
import {type NewsTextKey, newsText} from '@app/features/soverix_news/NewsMessages';
import {Button} from '@app/features/ui/button/Button';
import * as ModalCommands from '@app/features/ui/commands/ModalCommands';
import {modal} from '@app/features/ui/commands/ModalCommands';
import {Spinner} from '@app/features/ui/components/Spinner';
import type {SoverixNewsEntry} from '@fluxer/schema/src/domains/instance/SoverixNewsSchemas';
import {useLingui} from '@lingui/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';
import {useCallback, useEffect, useRef, useState} from 'react';

const logger = new Logger('NewsModal');
const MODAL_KEY = 'soverix-news';
const OPEN_ENTRIES = 5;

/** popup: opened by itself after start. menu: the user asked for it. */
type NewsOpener = 'popup' | 'menu';

const Notice: React.FC<{text: NewsTextKey; onRetry?: () => void}> = ({text, onRetry}) => (
	<div className={styles.notice} role="status" data-flx="soverix-news.notice.root">
		<p className={styles.noticeText} data-flx="soverix-news.notice.text">
			{newsText(text)}
		</p>
		{onRetry && (
			<Button variant="secondary" small onClick={onRetry} data-flx="soverix-news.notice.retry">
				{newsText('retry')}
			</Button>
		)}
	</div>
);

const Loading: React.FC = () => (
	<div className={styles.notice} role="status" aria-label={newsText('loading')} data-flx="soverix-news.loading.root">
		<Spinner size="medium" data-flx="soverix-news.loading.spinner" />
	</div>
);

/** Everything published, the newest first, without what the window shows above. */
const History: React.FC<{shownIds: ReadonlySet<string>}> = observer(({shownIds}) => {
	const [entries, setEntries] = useState<Array<SoverixNewsEntry>>([]);
	const [hasMore, setHasMore] = useState(true);
	const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
	const offset = useRef(0);
	const load = useCallback(async () => {
		setState('loading');
		try {
			// A page can be all above already.
			for (let found = 0, more = true; found === 0 && more; ) {
				const page = await NewsApi.history(offset.current);
				offset.current += page.entries.length;
				const earlier = page.entries.filter(({id}) => !shownIds.has(id));
				found = earlier.length;
				more = page.has_more;
				setEntries((known) => [...known, ...earlier.filter(({id}) => known.every((entry) => entry.id !== id))]);
				setHasMore(more);
			}
			setState('ready');
		} catch (error) {
			logger.warn('Could not load the earlier news', error);
			setState('failed');
		}
	}, [shownIds]);
	useEffect(() => void load(), [load]);
	return (
		<>
			{entries.map((entry) => (
				<NewsEntry key={entry.id} entry={entry} data-flx="soverix-news.history.entry" />
			))}
			{state === 'loading' && <Loading data-flx="soverix-news.history.loading" />}
			{state === 'failed' && (
				<Notice text="errorLoad" onRetry={() => void load()} data-flx="soverix-news.history.failed" />
			)}
			{state === 'ready' && entries.length === 0 && (
				<Notice text={shownIds.size > 0 ? 'earlierNone' : 'nothing'} data-flx="soverix-news.history.none" />
			)}
			{state === 'ready' && hasMore && (
				<div className={styles.actions} data-flx="soverix-news.history.actions">
					<Button variant="secondary" onClick={() => void load()} data-flx="soverix-news.history.more">
						{newsText('earlierMore')}
					</Button>
				</div>
			)}
		</>
	);
});

/** `unread`: what was unread when the window opened. It stays while the window is open. */
const Published: React.FC<{unread: ReadonlyArray<SoverixNewsEntry>}> = observer(({unread}) => {
	const [showAll, setShowAll] = useState(false);
	const [showHistory, setShowHistory] = useState(unread.length === 0);
	const [shownIds] = useState<ReadonlySet<string>>(() => new Set(unread.map(({id}) => id)));
	const visible = showAll ? unread : unread.slice(0, OPEN_ENTRIES);
	const hidden = unread.length - visible.length;
	return (
		<>
			{visible.map((entry) => (
				<NewsEntry key={entry.id} entry={entry} data-flx="soverix-news.published.entry" />
			))}
			{(hidden > 0 || !showHistory) && (
				<div className={styles.actions} data-flx="soverix-news.published.actions">
					{hidden > 0 && (
						<Button variant="secondary" onClick={() => setShowAll(true)} data-flx="soverix-news.published.more">
							{newsText('more', {count: hidden})}
						</Button>
					)}
					{!showHistory && (
						<Button variant="secondary" onClick={() => setShowHistory(true)} data-flx="soverix-news.published.earlier">
							{newsText('earlier')}
						</Button>
					)}
				</div>
			)}
			{showHistory && (
				<section className={styles.history} data-flx="soverix-news.published.history">
					<h2 className={styles.historyTitle} data-flx="soverix-news.published.history-title">
						{newsText('earlier')}
					</h2>
					<History shownIds={shownIds} data-flx="soverix-news.published.history-list" />
				</section>
			)}
		</>
	);
});

const Drafts: React.FC = observer(() => {
	const [drafts, setDrafts] = useState<Array<SoverixNewsEntry> | null>(null);
	const [failed, setFailed] = useState(false);
	const load = useCallback(() => {
		setFailed(false);
		NewsApi.drafts().then(setDrafts, (error) => {
			logger.warn('Could not load the drafts', error);
			setFailed(true);
		});
	}, []);
	useEffect(load, [load]);
	if (failed) return <Notice text="errorLoad" onRetry={load} data-flx="soverix-news.drafts.failed" />;
	if (!drafts) return <Loading data-flx="soverix-news.drafts.loading" />;
	return (
		<>
			<p className={styles.hint} data-flx="soverix-news.drafts.hint">
				{newsText(News.enabled ? 'draftsHint' : 'offHint')}
			</p>
			{drafts.length === 0 && <Notice text="draftsNone" data-flx="soverix-news.drafts.none" />}
			{drafts.map((entry) => (
				<NewsEntry key={entry.id} entry={entry} draft data-flx="soverix-news.drafts.entry" />
			))}
		</>
	);
});

const NewsModal: React.FC<{opener: NewsOpener}> = observer(({opener}) => {
	useLingui();
	const [tab, setTab] = useState<'live' | 'drafts'>(News.enabled ? 'live' : 'drafts');
	const [unread, setUnread] = useState<ReadonlyArray<SoverixNewsEntry> | null>(
		opener === 'popup' ? () => [...News.unread] : null,
	);
	useEffect(() => {
		if (opener === 'popup') {
			const ids = News.unread.map(({id}) => id);
			return () => News.markRead(ids);
		}
		// The user came for the news, so opening it counts. Take the latest: the last answer can be an hour old.
		let active = true;
		const show = () => {
			if (!active) return;
			const entries = [...News.unread];
			setUnread(entries);
			News.markRead(entries.map(({id}) => id));
		};
		News.refresh().then(show, show);
		return () => {
			active = false;
		};
	}, [opener]);
	const tabs = News.enabled && News.canPreview ? (['live', 'drafts'] as const) : [];
	return (
		<Modal.Root size="large" data-flx="soverix-news.news-modal.root">
			<Modal.Header title={newsText('title')} data-flx="soverix-news.news-modal.header" />
			<Modal.Content padding="none" data-flx="soverix-news.news-modal.content">
				<div className={styles.window} data-flx="soverix-news.news-modal.window">
					{tabs.length > 0 && (
						<div className={styles.tabs} role="group" data-flx="soverix-news.news-modal.tabs">
							{tabs.map((key) => (
								<button
									key={key}
									type="button"
									className={clsx(styles.tab, key === tab && styles.tabSelected)}
									aria-pressed={key === tab}
									onClick={() => setTab(key)}
									data-flx="soverix-news.news-modal.tab"
								>
									{newsText(key === 'live' ? 'tabLive' : 'tabDrafts')}
								</button>
							))}
						</div>
					)}
					{tab === 'drafts' && <Drafts data-flx="soverix-news.news-modal.drafts" />}
					{tab === 'live' && !unread && <Loading data-flx="soverix-news.news-modal.loading" />}
					{tab === 'live' && unread && <Published unread={unread} data-flx="soverix-news.news-modal.published" />}
				</div>
			</Modal.Content>
			{News.enabled && (
				<div className={styles.footer} data-flx="soverix-news.news-modal.footer">
					<NewsAutoShowSwitch data-flx="soverix-news.news-modal.auto-show" />
				</div>
			)}
		</Modal.Root>
	);
});

export function openNewsModal(opener: NewsOpener): void {
	ModalCommands.pushWithKey(
		modal(() => <NewsModal opener={opener} data-flx="soverix-news.open-news-modal.modal" />),
		MODAL_KEY,
	);
}
