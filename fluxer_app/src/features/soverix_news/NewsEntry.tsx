// SPDX-License-Identifier: AGPL-3.0-or-later

import Accessibility from '@app/features/accessibility/state/Accessibility';
import {useShouldAnimate} from '@app/features/app/hooks/useShouldAnimate';
import {SafeMarkdown} from '@app/features/messaging/components/markdown';
import {MarkdownContext} from '@app/features/messaging/components/markdown/renderers/RendererTypes';
import styles from '@app/features/soverix_news/News.module.css';
import {type NewsTextKey, newsText} from '@app/features/soverix_news/NewsMessages';
import {remFromPx} from '@app/features/theme/layout/RemFromPx';
import markupStyles from '@app/features/theme/styles/Markup.module.css';
import * as AvatarUtils from '@app/features/user/utils/AvatarUtils';
import {getFormattingLocale} from '@app/features/user/utils/LocaleUtils';
import {
	SOVERIX_NEWS_COLORS,
	type SoverixNewsSectionType,
	soverixNewsColorOf,
} from '@fluxer/constants/src/SoverixNewsConstants';
import type {
	SoverixNewsCover,
	SoverixNewsEntry,
	SoverixNewsSection,
	SoverixNewsText,
} from '@fluxer/schema/src/domains/instance/SoverixNewsSchemas';
import {i18n} from '@lingui/core';
import {useLingui} from '@lingui/react';
import {
	type Icon,
	MegaphoneIcon,
	PlusIcon,
	PushPinIcon,
	SparkleIcon,
	StarIcon,
	WrenchIcon,
} from '@phosphor-icons/react';
import {clsx} from 'clsx';
import {observer} from 'mobx-react-lite';
import type React from 'react';

const SECTION_LOOK: Readonly<Record<SoverixNewsSectionType, {icon: Icon; title: NewsTextKey | null}>> = {
	new: {icon: PlusIcon, title: 'sectionNew'},
	improved: {icon: SparkleIcon, title: 'sectionImproved'},
	fixed: {icon: WrenchIcon, title: 'sectionFixed'},
	important: {icon: MegaphoneIcon, title: 'sectionImportant'},
	custom: {icon: StarIcon, title: null},
};
/** Of the window on desktop. */
const COVER_CSS_WIDTH = 720;

/** English where there is no Hungarian text. */
export function newsLocalized(text: SoverixNewsText): string {
	return (i18n.locale === 'hu' || i18n.locale.startsWith('hu-') ? text.hu : null) ?? text.en;
}

const Cover: React.FC<{cover: SoverixNewsCover; alt: SoverixNewsText | null}> = observer(({cover, alt}) => {
	const animate = useShouldAnimate({kind: 'banner', isAnimated: cover.hash.startsWith('a_'), isHovering: true});
	const url = AvatarUtils.getGuildBannerURL(
		{id: cover.id, banner: cover.hash},
		animate && !Accessibility.useReducedMotion,
		Math.min(window.innerWidth, COVER_CSS_WIDTH),
	);
	return (
		<img
			className={styles.cover}
			src={url}
			alt={alt ? newsLocalized(alt) : ''}
			width={cover.width}
			height={cover.height}
			data-flx="soverix-news.cover.image"
		/>
	);
});

const Markdown: React.FC<{text: SoverixNewsText}> = ({text}) => (
	<div className={clsx(markupStyles.markup, styles.text)} dir="auto" data-flx="soverix-news.markdown.text">
		<SafeMarkdown
			content={newsLocalized(text)}
			options={{context: MarkdownContext.STANDARD_WITHOUT_JUMBO}}
			data-flx="soverix-news.markdown.content"
		/>
	</div>
);

const Section: React.FC<{section: SoverixNewsSection}> = observer(({section}) => {
	const {icon: SectionIcon, title} = SECTION_LOOK[section.type] ?? SECTION_LOOK.custom;
	const color = SOVERIX_NEWS_COLORS[soverixNewsColorOf(section)] ?? SOVERIX_NEWS_COLORS.violet;
	return (
		<section
			className={styles.section}
			style={{'--news-light': color.light, '--news-dark': color.dark} as React.CSSProperties}
			data-flx="soverix-news.section.root"
		>
			<span className={styles.sectionIcon} aria-hidden="true" data-flx="soverix-news.section.icon-frame">
				<SectionIcon size={remFromPx(16)} weight="bold" data-flx="soverix-news.section.icon" />
			</span>
			<div className={styles.sectionBody} data-flx="soverix-news.section.body">
				<h4 className={styles.sectionTitle} dir="auto" data-flx="soverix-news.section.title">
					{section.title ? newsLocalized(section.title) : title && newsText(title)}
				</h4>
				<Markdown text={section.body} data-flx="soverix-news.section.markdown" />
			</div>
		</section>
	);
});

const dateParts = (date: Date) => {
	const format = (options: Intl.DateTimeFormatOptions) =>
		new Intl.DateTimeFormat(getFormattingLocale(), options).format(date);
	return {
		day: String(date.getDate()),
		month: format({month: 'short'}),
		year: date.getFullYear() === new Date().getFullYear() ? null : String(date.getFullYear()),
		full: format({dateStyle: 'long'}),
		time: format({dateStyle: 'medium', timeStyle: 'short'}),
	};
};

/** One entry: the date in the margin, the sections along a line. */
export const NewsEntry: React.FC<{entry: SoverixNewsEntry; draft?: boolean}> = observer(({entry, draft = false}) => {
	useLingui();
	const date = entry.publish_at ? dateParts(new Date(entry.publish_at)) : null;
	const draftLabel = date ? newsText('scheduled', {time: date.time}) : newsText('draft');
	return (
		<article className={styles.entry} data-flx="soverix-news.news-entry.article">
			<div data-flx="soverix-news.news-entry.date">
				{date && (
					<time dateTime={entry.publish_at ?? undefined} data-flx="soverix-news.news-entry.time">
						<span className={styles.srOnly} data-flx="soverix-news.news-entry.full-date">
							{date.full}
						</span>
						<span className={styles.dateParts} aria-hidden="true" data-flx="soverix-news.news-entry.date-parts">
							<span className={styles.day} data-flx="soverix-news.news-entry.day">
								{date.day}
							</span>
							<span className={styles.month} data-flx="soverix-news.news-entry.month">
								{date.month}
							</span>
							{date.year && (
								<span className={styles.month} data-flx="soverix-news.news-entry.year">
									{date.year}
								</span>
							)}
						</span>
					</time>
				)}
			</div>
			<div className={styles.content} data-flx="soverix-news.news-entry.content">
				{(draft || entry.pinned) && (
					<div className={styles.badges} data-flx="soverix-news.news-entry.badges">
						{draft && (
							<span className={styles.badge} data-flx="soverix-news.news-entry.draft">
								{draftLabel}
							</span>
						)}
						{entry.pinned && (
							<span className={styles.badge} data-flx="soverix-news.news-entry.pinned">
								<PushPinIcon size={remFromPx(12)} weight="fill" aria-hidden data-flx="soverix-news.news-entry.pin" />
								{newsText('pinned')}
							</span>
						)}
					</div>
				)}
				<h3 className={styles.title} dir="auto" data-flx="soverix-news.news-entry.title">
					{newsLocalized(entry.title)}
				</h3>
				{entry.cover && <Cover cover={entry.cover} alt={entry.cover_alt} data-flx="soverix-news.news-entry.cover" />}
				{entry.intro && <Markdown text={entry.intro} data-flx="soverix-news.news-entry.intro" />}
				<div className={styles.sections} data-flx="soverix-news.news-entry.sections">
					{entry.sections.map((section, index) => (
						<Section key={index} section={section} data-flx="soverix-news.news-entry.section" />
					))}
				</div>
			</div>
		</article>
	);
});
