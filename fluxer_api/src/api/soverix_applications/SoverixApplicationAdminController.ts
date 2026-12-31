// SPDX-License-Identifier: AGPL-3.0-or-later

import {AdminAuditReadActions} from '@app/api/admin/AdminAuditActions';
import {recordAdminRead, recordAdminWrite} from '@app/api/admin/AdminAuditRecorder';
import {requireAdminACL} from '@app/api/middleware/AdminMiddleware';
import {RateLimitMiddleware} from '@app/api/middleware/RateLimitMiddleware';
import {getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {AdminRateLimitConfigs} from '@app/api/rate_limit_configs/AdminRateLimitConfig';
import {
	resumeSoverixApplicationJoins,
	stopSoverixApplicationJoins,
} from '@app/api/soverix_applications/SoverixApplicationFeatures';
import {soverixApplicationRepository as applications} from '@app/api/soverix_applications/SoverixApplicationRepository';
import type {HonoApp} from '@app/api/types/HonoEnv';
import {Validator} from '@app/api/Validator';
import {AdminACLs} from '@fluxer/constants/src/AdminACLs';
import {GuildFeatures} from '@fluxer/constants/src/GuildConstants';
import {z} from 'zod';

const EnabledRequest = z.object({enabled: z.boolean()});
const StoppedRequest = z.object({stopped: z.boolean()});

/** The communities with applications. Staff sees how many are open, never what is in them. */
async function listCommunities() {
	const stopped = new Set(await applications.listStoppedGuilds());
	const rows = (await applications.listGuilds()).filter(({enabled}) => enabled);
	const communities = await Promise.all(
		rows.map(async ({guild_id: guildId}) => {
			const guild = await getGuildRepository().findUnique(guildId);
			if (!guild) return null;
			const open = (await applications.list(guildId)).filter(({status}) => status === 'open').length;
			return {
				guild_id: guildId.toString(),
				name: guild.name,
				open,
				// A pause with an end does not count, it would end during a rollback.
				invites_disabled: guild.features.has(GuildFeatures.INVITES_DISABLED) && guild.invitesPausedUntil === null,
				stopped: stopped.has(guildId.toString()),
			};
		}),
	);
	return communities.filter((community) => community !== null);
}

/* No OpenAPI() metadata on purpose, see SoverixApplicationController. */
export function SoverixApplicationAdminController(app: HonoApp) {
	app.get(
		'/admin/soverix/applications',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_LOOKUP),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_VIEW),
		async (ctx) => {
			const [enabled, communities] = await Promise.all([applications.isEnabled(), listCommunities()]);
			await recordAdminRead(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: AdminAuditReadActions.GET_INSTANCE_CONFIG,
				metadata: {section: 'soverix_applications'},
			});
			return ctx.json({enabled, communities});
		},
	);
	app.put(
		'/admin/soverix/applications/enabled',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', EnabledRequest),
		async (ctx) => {
			const {enabled} = ctx.req.valid('json');
			await applications.setEnabled(enabled);
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_set_applications_enabled',
				metadata: {enabled},
			});
			return ctx.json({enabled});
		},
	);
	// The first step of a rollback, see stopSoverixApplicationJoins.
	app.put(
		'/admin/soverix/applications/stopped',
		RateLimitMiddleware(AdminRateLimitConfigs.ADMIN_GUILD_MODIFY),
		requireAdminACL(AdminACLs.INSTANCE_CONFIG_UPDATE),
		Validator('json', StoppedRequest),
		async (ctx) => {
			const {stopped} = ctx.req.valid('json');
			const locks = ctx.get('cacheService');
			const actorId = ctx.get('adminUserId');
			if (stopped) await stopSoverixApplicationJoins(locks, actorId);
			else await resumeSoverixApplicationJoins(locks, actorId);
			await recordAdminWrite(ctx, {
				targetType: 'instance_config',
				targetId: 0n,
				action: 'soverix_set_applications_stopped',
				metadata: {stopped},
			});
			return ctx.json({communities: await listCommunities()});
		},
	);
}
