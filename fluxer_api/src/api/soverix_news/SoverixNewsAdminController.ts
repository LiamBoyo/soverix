// SPDX-License-Identifier: AGPL-3.0-or-later

import {AdminAuditReadActions} from '@app/api/admin/AdminAuditActions';
import {recordAdminRead, recordAdminWrite} from '@app/api/admin/AdminAuditRecorder';
import {requireAdminACL} from '@app/api/middleware/AdminMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {AdminRateLimitConfigs} from '@app/api/rate_limit_configs/AdminRateLimitConfig';
import {
	createSoverixNewsEntry,
	deleteSoverixNewsEntry,
	getSoverixNewsAdminView,
	publishSoverixNewsEntry,
	removeSoverixNewsCover,
	setSoverixNewsCover,
	unpublishSoverixNewsEntry,
	updateSoverixNewsEntry,
} from '@app/api/soverix_news/SoverixNewsEntries';
import {soverixNewsRepository as news} from '@app/api/soverix_news/SoverixNewsRepository';
import type {HonoApp, HonoEnv} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {AdminACLs} from '@fluxer/constants/src/AdminACLs';
import {SOVERIX_NEWS_POPUP_GAP_DAYS_MAX} from '@fluxer/constants/src/SoverixNewsConstants';
import {
	type SoverixNewsAdminEntry,
	SoverixNewsEntryRequest,
} from '@fluxer/schema/src/domains/instance/SoverixNewsSchemas';
import {createBase64ImageType} from '@fluxer/schema/src/primitives/FileValidators';
import type {Context} from 'hono';
import {z} from 'zod';

const BASE = '/admin/soverix/news';

const ConfigRequest = z.object({
	enabled: z.boolean().optional(),
	popup_gap_days: z.number().int().min(0).max(SOVERIX_NEWS_POPUP_GAP_DAYS_MAX).optional(),
});
const EntryParam = z.object({entry_id: z.uuid()});
const PublishRequest = z.object({publish_at: z.iso.datetime({offset: true}).nullish()});
const CoverRequest = z.object({image: createBase64ImageType()});

/** The texts are not in the log, they can be long. The entry shows them. */
async function recordEntry(ctx: Context<HonoEnv>, action: string, entry: SoverixNewsAdminEntry): Promise<void> {
	await recordAdminWrite(ctx, {
		targetType: 'instance_config',
		targetId: 0n,
		action,
		metadata: {entry_id: entry.id, title: entry.title.en, publish_at: entry.publish_at},
	});
}

/* No OpenAPI() metadata on purpose, see SoverixNewsController. */
export function SoverixNewsAdminController(app: HonoApp) {
	const canView = requireAdminACL(AdminACLs.INSTANCE_CONFIG_VIEW);
	const canUpdate = requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE);
	const lookupLimit = RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_LOOKUP);
	const modifyLimit = RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY);

	app.get(BASE, lookupLimit, canView, async (ctx) => {
		const view = await getSoverixNewsAdminView();
		await recordAdminRead(ctx, {
			targetType: 'instance_config',
			targetId: 0n,
			action: AdminAuditReadActions.GET_INSTANCE_CONFIG,
			metadata: {section: 'soverix_news'},
		});
		return ctx.json(view);
	});
	app.put(`${BASE}/config`, modifyLimit, canUpdate, Validator('json', ConfigRequest), async (ctx) => {
		const {enabled, popup_gap_days: gap} = ctx.req.valid('json');
		if (enabled !== undefined) await news.setConfig('enabled', String(enabled));
		if (gap !== undefined) await news.setConfig('popup_gap_days', String(gap));
		await recordAdminWrite(ctx, {
			targetType: 'instance_config',
			targetId: 0n,
			action: 'soverix_update_news_config',
			metadata: {enabled, popup_gap_days: gap},
		});
		return ctx.json({enabled, popup_gap_days: gap});
	});
	app.post(`${BASE}/entries`, modifyLimit, canUpdate, Validator('json', SoverixNewsEntryRequest), async (ctx) => {
		const entry = await createSoverixNewsEntry(ctx.req.valid('json'));
		await recordEntry(ctx, 'soverix_create_news_entry', entry);
		return ctx.json(entry);
	});
	app.put(
		`${BASE}/entries/:entry_id`,
		modifyLimit,
		canUpdate,
		Validator('param', EntryParam),
		Validator('json', SoverixNewsEntryRequest),
		async (ctx) => {
			const entry = await updateSoverixNewsEntry(ctx.req.valid('param').entry_id, ctx.req.valid('json'));
			await recordEntry(ctx, 'soverix_update_news_entry', entry);
			return ctx.json(entry);
		},
	);
	app.delete(`${BASE}/entries/:entry_id`, modifyLimit, canUpdate, Validator('param', EntryParam), async (ctx) => {
		const entry = await deleteSoverixNewsEntry(ctx.req.valid('param').entry_id);
		await recordEntry(ctx, 'soverix_delete_news_entry', entry);
		return ctx.json(entry);
	});
	app.post(
		`${BASE}/entries/:entry_id/publish`,
		modifyLimit,
		canUpdate,
		Validator('param', EntryParam),
		Validator('json', PublishRequest),
		async (ctx) => {
			const {publish_at: publishAt} = ctx.req.valid('json');
			const entry = await publishSoverixNewsEntry(
				ctx.req.valid('param').entry_id,
				publishAt ? new Date(publishAt) : null,
			);
			await recordEntry(ctx, 'soverix_publish_news_entry', entry);
			return ctx.json(entry);
		},
	);
	app.post(
		`${BASE}/entries/:entry_id/unpublish`,
		modifyLimit,
		canUpdate,
		Validator('param', EntryParam),
		async (ctx) => {
			const entry = await unpublishSoverixNewsEntry(ctx.req.valid('param').entry_id);
			await recordEntry(ctx, 'soverix_unpublish_news_entry', entry);
			return ctx.json(entry);
		},
	);
	app.put(
		`${BASE}/entries/:entry_id/cover`,
		modifyLimit,
		canUpdate,
		Validator('param', EntryParam),
		Validator('json', CoverRequest),
		async (ctx) => {
			const image = ctx.req.valid('json').image;
			const entry = await setSoverixNewsCover(ctx.req.valid('param').entry_id, image);
			await recordEntry(ctx, 'soverix_set_news_cover', entry);
			return ctx.json(entry);
		},
	);
	app.delete(`${BASE}/entries/:entry_id/cover`, modifyLimit, canUpdate, Validator('param', EntryParam), async (ctx) => {
		const entry = await removeSoverixNewsCover(ctx.req.valid('param').entry_id);
		await recordEntry(ctx, 'soverix_remove_news_cover', entry);
		return ctx.json(entry);
	});
}
