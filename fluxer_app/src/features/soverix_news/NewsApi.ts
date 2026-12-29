// SPDX-License-Identifier: AGPL-3.0-or-later

import Config from '@app/features/app/config/Config';
import {http} from '@app/features/platform/transport/RestTransport';
import type {
	SoverixNewsEntry,
	SoverixNewsHistoryResponse,
	SoverixNewsStateResponse,
} from '@fluxer/schema/src/domains/instance/SoverixNewsSchemas';

const PATH = '/users/@me/soverix-news';
/** The API leaves out what a newer client is needed for. */
const VERSION = Config.BUILD_VERSION || 'dev';
const VERSION_QUERY = `client_version=${encodeURIComponent(VERSION)}`;

export const NewsApi = {
	state: async () => (await http.get<SoverixNewsStateResponse>(`${PATH}?${VERSION_QUERY}`)).body,
	history: async (offset: number) =>
		(await http.get<SoverixNewsHistoryResponse>(`${PATH}/history?${VERSION_QUERY}&offset=${offset}`)).body,
	drafts: async () => (await http.get<{entries: Array<SoverixNewsEntry>}>(`${PATH}/drafts`)).body.entries,
	takePopup: async () =>
		(await http.post<{open: boolean}>(`${PATH}/popup`, {body: {client_version: VERSION}})).body.open,
	markRead: async (ids: ReadonlyArray<string>) => {
		await http.post(`${PATH}/read`, {body: {ids}});
	},
	setAutoShow: async (autoShow: boolean) => {
		await http.patch(PATH, {body: {auto_show: autoShow}});
	},
};
