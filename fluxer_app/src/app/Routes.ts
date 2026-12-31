// SPDX-License-Identifier: AGPL-3.0-or-later

import RuntimeConfig from '@app/features/app/state/RuntimeConfig';
import {marketingUrl} from '@app/features/messaging/utils/MessagingUrlUtils';
import {resolveSoverixHelpArticleUrl} from '@fluxer/constants/src/SoverixHelpCenterConstants';
import {OFFICIAL_FEEDBACK_URL} from '@fluxer/instance_bootstrap/src/OfficialInstance';

function hostedMarketingUrl(path: string): string | null {
	return RuntimeConfig.isSelfHosted() ? null : marketingUrl(path);
}

const CHANNEL_SCOPE_ROOTS: ReadonlySet<string> = new Set(['@me', '@favorites', '@explore', '@discover']);

function channelsRoot(pathname: string): string | null {
	return pathname.startsWith('/channels/') ? (pathname.split('/')[2] ?? '') : null;
}

export const Routes = {
	HOME: '/',
	APP: '/app',
	LOGIN: '/login',
	REGISTER: '/register',
	FORGOT_PASSWORD: '/forgot',
	RESET_PASSWORD: '/reset',
	RECOVER_ACCOUNT: '/recover',
	VERIFY_EMAIL: '/verify',
	AUTHORIZE_IP: '/authorize-ip',
	EMAIL_REVERT: '/wasntme',
	PENDING: '/pending',
	OAUTH_AUTHORIZE: '/oauth2/authorize',
	SSO_CALLBACK: '/auth/sso/callback',
	INVITE_REGISTER: '/invite/:code',
	INVITE_LOGIN: '/invite/:code/login',
	GIFT_REGISTER: '/gift/:code',
	GIFT_LOGIN: '/gift/:code/login',
	THEME_REGISTER: '/theme/:themeId',
	THEME_LOGIN: '/theme/:themeId/login',
	ME: '/channels/@me',
	FAVORITES: '/channels/@favorites',
	DISCOVER: '/channels/@explore',
	LEGACY_DISCOVER: '/channels/@discover',
	BOOKMARKS: '/bookmarks',
	MENTIONS: '/mentions',
	NOTIFICATIONS: '/notifications',
	YOU: '/you',
	REPORT: '/report',
	PREMIUM_CALLBACK: '/premium-callback',
	CONNECTION_CALLBACK: '/connection-callback',
	USER_PROFILE: '/users/:userId',
	// Soverix applications. The API writes this one and guildApplications into its messages.
	APPLY: '/apply/:guildId',
	PLUTONIUM: '/channels/@premium',
	// Soverix Social feed. Not `/social`: the edge routes `/social/*` to the Social backend.
	SOCIAL: '/channels/@social',
	// Soverix LevelUP: the global leaderboard.
	LEVELS: '/channels/@levels',
	LEGACY_PLUTONIUM: '/plutonium',
	OPERATOR_PASS: '/channels/@operator-pass',
	CHECKOUT: '/channels/@checkout/:product',
	terms: (): string | null => RuntimeConfig.termsUrl ?? hostedMarketingUrl('terms'),
	privacy: (): string | null => RuntimeConfig.privacyUrl ?? hostedMarketingUrl('privacy'),
	guidelines: (): string | null => RuntimeConfig.guidelinesUrl ?? hostedMarketingUrl('guidelines'),
	operatorPassInfo: () => marketingUrl('pass'),
	help: (): string => 'https://help.soverix.chat',
	helpArticle: resolveSoverixHelpArticleUrl,
	patchNotes: (): string | null => null,
	feedback: (): string | null => (RuntimeConfig.isSelfHosted() ? null : OFFICIAL_FEEDBACK_URL),
	donate: (): string | null => null,
	operatorPassTerms: () => marketingUrl('operator-pass-terms'),
	operatorPassPrivacy: () => marketingUrl('operator-pass-privacy'),
	dmChannel: (channelId: string) => `/channels/@me/${channelId}`,
	favoritesChannel: (channelId: string) => `/channels/@favorites/${channelId}`,
	guildMembers: (guildId: string) => `/channels/${guildId}/members`,
	guildRoles: (guildId: string) => `/channels/${guildId}/roles`,
	guildHome: (guildId: string) => `/channels/${guildId}/home`,
	guildChannel: (guildId: string, channelId?: string) =>
		channelId ? `/channels/${guildId}/${channelId}` : `/channels/${guildId}`,
	channelMessage: (guildId: string, channelId: string, messageId: string) =>
		`${Routes.guildChannel(guildId, channelId)}/${messageId}`,
	threadPanel: (guildId: string, channelId: string, threadId: string, messageId?: string) =>
		`${Routes.guildChannel(guildId, channelId)}/threads/${threadId}${messageId ? `/${messageId}` : ''}`,
	dmChannelMessage: (channelId: string, messageId: string) => `${Routes.dmChannel(channelId)}/${messageId}`,
	favoritesChannelMessage: (channelId: string, messageId: string) =>
		`${Routes.favoritesChannel(channelId)}/${messageId}`,
	inviteRegister: (code: string) => `/invite/${code}`,
	inviteLogin: (code: string) => `/invite/${code}/login`,
	giftRegister: (code: string) => `/gift/${code}`,
	giftLogin: (code: string) => `/gift/${code}/login`,
	theme: (themeId: string) => `/theme/${themeId}`,
	themeRegister: (themeId: string) => `/theme/${themeId}`,
	themeLogin: (themeId: string) => `/theme/${themeId}/login`,
	userProfile: (userId: string) => `/users/${userId}`,
	apply: (guildId: string) => `/apply/${guildId}`,
	guildApplications: (guildId: string) => `/channels/${guildId}/applications`,
	isSpecialPage: (pathname: string) =>
		pathname === Routes.BOOKMARKS ||
		pathname === Routes.MENTIONS ||
		pathname === Routes.NOTIFICATIONS ||
		pathname === Routes.YOU,
	isDMRoute: (pathname: string) => pathname.startsWith('/channels/@me'),
	isHomeRoute: (pathname: string) =>
		Routes.isDMRoute(pathname) ||
		pathname === Routes.PLUTONIUM ||
		pathname === Routes.SOCIAL ||
		pathname === Routes.LEVELS ||
		pathname === Routes.OPERATOR_PASS ||
		Routes.isSpecialPage(pathname),
	isFavoritesRoute: (pathname: string) => pathname.startsWith('/channels/@favorites'),
	isDiscoverRoute: (pathname: string) =>
		pathname.startsWith(Routes.DISCOVER) || pathname.startsWith(Routes.LEGACY_DISCOVER),
	isChannelRoute: (pathname: string) => {
		const root = channelsRoot(pathname);
		return root !== null && (!root.startsWith('@') || CHANNEL_SCOPE_ROOTS.has(root));
	},
	isGuildChannelRoute: (pathname: string) => {
		const root = channelsRoot(pathname);
		return root !== null && !root.startsWith('@');
	},
} as const;
