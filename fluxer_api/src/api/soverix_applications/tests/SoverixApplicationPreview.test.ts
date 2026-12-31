// SPDX-License-Identifier: AGPL-3.0-or-later

import {createTestAccount, setUserACLs, type TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {pruneGuildVisits} from '@app/api/guild/visits/GuildVisitLifecycle';
import {guildVisitRepository, resolveGuildVisitorAccess} from '@app/api/guild/visits/GuildVisitorAccess';
import {getGuildRepository, getInstanceConfigRepository} from '@app/api/middleware/ServiceSingletons';
import {soverixApplicationRepository as applications} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {
	codeOf,
	createSoverixApplicationGuild,
	type SoverixApplicationTestGuild,
	uid,
	WHY,
} from '@app/api/soverix_applications/tests/SoverixApplicationTestUtils';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {DiscoveryCategories} from '@fluxer/constants/src/DiscoveryConstants';
import {GuildFeatures} from '@fluxer/constants/src/GuildConstants';
import {GuildVisitSources} from '@fluxer/constants/src/GuildVisitConstants';
import {afterEach, beforeEach, describe, expect, test} from 'vitest';

describe('Soverix applications: what others see of the community', () => {
	let harness: ApiTestHarness;
	let g: SoverixApplicationTestGuild;
	let admin: TestAccount;

	const features = async () => (await getGuildRepository().findUnique(g.gid))!.features;
	const setFeatures = (list: Array<string>) =>
		g.as(g.owner).patch(`/guilds/${g.guildId}`).body({features: list}).execute();
	const visit = (account: TestAccount) => g.as(account).post(`/invites/${g.invite}/visit`).body(null).executeRaw();
	const startOperatorVisit = async (account: TestAccount) => {
		await guildVisitRepository().upsert({
			user_id: uid(account),
			guild_id: g.gid,
			source: GuildVisitSources.OPERATOR,
			invite_code: null,
			invite_expires_at: null,
			started_at: new Date(),
			opened_at: new Date(),
		});
	};
	const canLook = async (account: TestAccount) =>
		(await resolveGuildVisitorAccess({userId: uid(account), guildId: g.gid})) !== null;
	const list = async () => {
		await createBuilder(harness, '')
			.post(`/test/guilds/${g.guildId}/member-count`)
			.body({member_count: 1000})
			.execute();
		await g
			.as(g.owner)
			.post(`/guilds/${g.guildId}/discovery`)
			.body({description: 'Everybody is welcome here', category_type: DiscoveryCategories.GAMING})
			.execute();
		await g.as(admin).patch(`/admin/discovery/applications/${g.guildId}`).body({status: 'approved'}).execute();
	};
	const stop = (stopped: boolean) => g.as(admin).put('/admin/soverix/applications/stopped').body({stopped}).execute();

	beforeEach(async () => {
		harness = await createApiTestHarness();
		g = await createSoverixApplicationGuild(harness);
		admin = await setUserACLs(harness, await createTestAccount(harness), [
			'admin:authenticate',
			'discovery:review',
			'instance:config:view',
			'instance:config:update',
		]);
		await getInstanceConfigRepository().updateGuildVisitsConfig({enabled: true, user_basis_points: 10000});
	});
	afterEach(async () => {
		await harness.shutdown();
	});

	test('the preview goes off with the applications, and only the owner turns it on again', async () => {
		await setFeatures([GuildFeatures.VISITS_ENABLED]);
		const account = await createTestAccount(harness);
		expect((await visit(account)).response.status).toBe(200);
		expect(await canLook(account)).toBe(true);
		await g.turnOn();
		expect(await features()).not.toContain(GuildFeatures.VISITS_ENABLED);
		expect(await canLook(account)).toBe(false);
		// Nobody can look around, but they learn that they can apply.
		const other = await createTestAccount(harness);
		expect(await codeOf(visit(other))).toBe('SOVERIX_APPLICATION_REQUIRED');
		expect((await g.own(other)).offers).toHaveLength(1);
		await list();
		expect(await features()).toContain(GuildFeatures.DISCOVERABLE);
		expect(await features()).not.toContain(GuildFeatures.VISITS_ENABLED);
		const preview = () =>
			g.as(other).get(`/discovery/guilds/${g.guildId}/channels/${g.channelId}/preview`).executeRaw();
		expect((await preview()).response.ok).toBe(false);
		await setFeatures([GuildFeatures.VISITS_ENABLED]);
		expect((await visit(other)).response.status).toBe(200);
		expect(await canLook(other)).toBe(true);
	});

	test('the discovery still turns the preview on for everybody else', async () => {
		await setFeatures([]);
		await list();
		expect(await features()).toContain(GuildFeatures.VISITS_ENABLED);
	});

	test('a visit through an automatic invite ends too', async () => {
		await setFeatures([]);
		const account = await createTestAccount(harness);
		await startOperatorVisit(account);
		expect(await canLook(account)).toBe(true);
		expect(await pruneGuildVisits(g.gid, 'disabled', async () => true)).toBe(0);
		await g.turnOn();
		expect(await canLook(account)).toBe(false);
		await pruneGuildVisits(g.gid, 'disabled', async () => true);
		expect(await guildVisitRepository().get(uid(account), g.gid)).toBeNull();
	});

	test('staff can close every community with applications before a rollback, and open them again', async () => {
		await g.turnOn();
		const other = await createSoverixApplicationGuild(harness);
		await other.turnOn({questions: [WHY]});
		await other
			.as(other.owner)
			.patch(`/guilds/${other.guildId}`)
			.body({features: [GuildFeatures.INVITES_DISABLED]})
			.execute();
		const third = await createSoverixApplicationGuild(harness);
		const has = async (guild: SoverixApplicationTestGuild) =>
			(await getGuildRepository().findUnique(guild.gid))!.features.has(GuildFeatures.INVITES_DISABLED);
		await stop(true);
		expect([await has(g), await has(other), await has(third)]).toEqual([true, true, false]);
		expect((await g.form(await createTestAccount(harness))).paused).toBe('invites');
		const {communities} = await g.as(admin).get('/admin/soverix/applications').execute();
		expect(communities).toHaveLength(2);
		// Twice is no problem.
		await stop(true);
		expect(await applications.listStoppedGuilds()).toEqual([g.guildId]);
		await stop(false);
		expect([await has(g), await has(other)]).toEqual([false, true]);
		expect(await applications.listStoppedGuilds()).toEqual([]);
	});

	test('a pause that would end by itself does not end during a rollback', async () => {
		await g.turnOn();
		const guild = (await getGuildRepository().findUnique(g.gid))!;
		await getGuildRepository().upsertPartial(
			g.gid,
			{
				features: new Set([...guild.features, GuildFeatures.INVITES_DISABLED, GuildFeatures.RAID_DETECTED]),
				invites_paused_until: new Date(Date.now() + 60_000),
			},
			guild.toRow(),
		);
		// The list must not call it safe for a rollback.
		const isPaused = async () =>
			(await g.as(admin).get('/admin/soverix/applications').execute()).communities[0].invites_disabled;
		expect(await isPaused()).toBe(false);
		await stop(true);
		expect(await isPaused()).toBe(true);
		expect((await getGuildRepository().findUnique(g.gid))!.invitesPausedUntil).toBeNull();
		expect(await features()).toContain(GuildFeatures.INVITES_DISABLED);
		await stop(false);
		expect(await features()).not.toContain(GuildFeatures.INVITES_DISABLED);
		expect(await features()).not.toContain(GuildFeatures.RAID_DETECTED);
	});
});
