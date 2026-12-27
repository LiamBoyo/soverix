// SPDX-License-Identifier: AGPL-3.0-or-later

import type {TestAccount} from '@app/api/auth/tests/AuthTestUtils';
import {createChannelID, createGuildID, type UserID} from '@app/api/BrandedTypes';
import {createPermissionOverwrite} from '@app/api/channel/tests/ChannelTestUtils';
import {createTestChannelService} from '@app/api/channel/tests/CrosspostTestUtils';
import {recordGuildDeletions} from '@app/api/guild/tests/GuildDeletionTestUtils';
import {createChannel, setupTestGuildWithMembers} from '@app/api/guild/tests/GuildTestUtils';
import {ensureSessionStarted} from '@app/api/message/tests/MessageTestUtils';
import {phraseBlocklistCache} from '@app/api/middleware/PhraseBlocklistCache';
import {getChannelRepository, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import {soverixAutomationRepository as automation} from '@app/api/soverix_automation/SoverixAutomationRepository';
import {
	type SoverixWordFilterLogPayload,
	sendSoverixWordFilterLog,
} from '@app/api/soverix_automation/SoverixWordFilterLog';
import {setSoverixWordFilterSwitch} from '@app/api/soverix_automation/SoverixWordFilterService';
import {SOVERIX_SENDERS, useSoverixSender} from '@app/api/soverix_automation/tests/SoverixSenderTestUtils';
import {type ApiTestHarness, createApiTestHarness} from '@app/api/test/ApiTestHarness';
import type {RecordingWorkerService} from '@app/api/test/RecordingWorkerService';
import {createBuilder} from '@app/api/test/TestRequestBuilder';
import {AuditLogActionType} from '@fluxer/constants/src/AuditLogActionType';
import {Permissions} from '@fluxer/constants/src/ChannelConstants';
import type {
	SoverixWordFilterResponse,
	SoverixWordFilterUpdateBody,
} from '@fluxer/schema/src/domains/guild/SoverixWordFilterSchemas';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

describe.each(SOVERIX_SENDERS)('Soverix word filter log, sent by %s', (sender) => {
	let harness: ApiTestHarness;
	let senderId: UserID;
	let worker: RecordingWorkerService;
	let owner: TestAccount;
	let member: TestAccount;
	let guildId: string;
	let channelId: string;
	let logId: string;

	const save = async (words: Array<string>, patch: Partial<SoverixWordFilterUpdateBody> = {}) =>
		createBuilder<SoverixWordFilterResponse>(harness, owner.token)
			.put(`/guilds/${guildId}/soverix-automation/word-filter`)
			.body({
				enabled: true,
				log_channel_id: logId,
				action: 'block',
				accents: true,
				exempt_moderators: true,
				exempt_role_ids: [],
				exempt_channel_ids: [],
				...patch,
				entries: {add: words.map((text) => ({text, mode: 'word', action: null})), change: [], remove: []},
				allowed: {add: [], remove: []},
			})
			.expect(200)
			.execute();
	/** Sends a message that the filter blocks, and returns the job of its log entry. */
	const block = async (content: string) => {
		const before = worker.byTask('soverixWordFilterLog').length;
		await createBuilder(harness, member.token)
			.post(`/channels/${channelId}/messages`)
			.body({content})
			.expect(403)
			.execute();
		await vi.waitFor(() => expect(worker.byTask('soverixWordFilterLog')).toHaveLength(before + 1));
		return worker.byTask('soverixWordFilterLog').at(-1)!.payload as never as SoverixWordFilterLogPayload;
	};
	/** Runs the job, and returns the newest message of the log channel. */
	const write = async (payload: SoverixWordFilterLogPayload) => {
		expect(await sendSoverixWordFilterLog(createTestChannelService(), payload)).toBe(true);
		const rows = await getChannelRepository().messages.listMessages(createChannelID(BigInt(logId)), undefined, 50);
		return rows.sort((a, b) => (a.id < b.id ? 1 : -1))[0]!;
	};
	const setLogVisible = async (visible: boolean) => {
		const view = Permissions.VIEW_CHANNEL.toString();
		await createPermissionOverwrite(harness, owner.token, logId, guildId, {
			type: 0,
			allow: visible ? view : '0',
			deny: visible ? '0' : view,
		});
	};

	beforeEach(async () => {
		harness = await createApiTestHarness();
		worker = recordGuildDeletions();
		const setup = await setupTestGuildWithMembers(harness, 1);
		owner = setup.owner;
		member = setup.members[0]!;
		guildId = setup.guild.id;
		channelId = (await createChannel(harness, owner.token, guildId, 'chat')).id;
		logId = (await createChannel(harness, owner.token, guildId, 'log')).id;
		await setLogVisible(false);
		await ensureSessionStarted(harness, owner.token);
		await ensureSessionStarted(harness, member.token);
		await automation.setEnabled(true);
		await setSoverixWordFilterSwitch(true);
		senderId = await useSoverixSender(harness, sender);
	});
	afterEach(async () => {
		vi.restoreAllMocks();
		phraseBlocklistCache.resetForTesting();
		await harness?.shutdown();
	});

	test('shows the full rule and only the part of the message that broke it', async () => {
		expect((await save(['szar'])).log_full_words).toBe(true);
		const job = await block('titkos sz4r mondat');
		expect(JSON.stringify(job)).not.toMatch(/titkos|mondat/u);
		const {content} = await write(job);
		expect(content).toContain('Rule: `szar` (whole word)');
		expect(content).toContain('Found: `sz4r`');
		expect(content).not.toMatch(/titkos|mondat/u);
	});

	test('masks the word when the community turns the full words off', async () => {
		await save(['szar'], {log_full_words: false});
		const job = await block('sz4r');
		// Not even the job has it.
		expect(JSON.stringify(job)).not.toMatch(/szar|sz4r/u);
		expect((await write(job)).content).toContain('Rule: `s**r` (whole word)');
		// Turned off between the message and the log entry.
		await save([], {log_full_words: true});
		const full = await block('sz4r');
		await save([], {log_full_words: false});
		expect((await write(full)).content).not.toMatch(/szar|sz4r/u);
	});

	test('masks the word where @everyone can read the log, and the settings say why', async () => {
		expect((await save(['szar'])).warnings).toEqual([]);
		const job = await block('sz4r');
		await setLogVisible(true);
		const {content} = await write(job);
		expect(content).toContain('Rule: `s**r` (whole word)');
		expect(content).not.toMatch(/szar|sz4r|Found/u);
		expect(await save([])).toMatchObject({log_full_words: true, warnings: ['log_public']});
		await setLogVisible(false);
		expect((await write(job)).content).toContain('Found: `sz4r`');
	});

	test('the shown part cannot leave the code or mention anyone', async () => {
		await save(['szar']);
		const job = await block('szar');
		const message = await write({
			...job,
			full_rule: '@everyone `**x**`',
			found: `\`\`@everyone <@${owner.userId}>\n**szar**\u202e\``,
		});
		const line = message.content!.split('\n').find((part) => part.startsWith('Found: '))!;
		expect(line).toBe(`Found: \`''@\u200beveryone <\u200b@\u200b${owner.userId}>**szar**'\``);
		expect(message.content).toContain("Rule: `@\u200beveryone '**x**'`");
		expect([...message.mentionedUserIds]).toEqual([]);
		expect(message.mentionEveryone).toBe(false);
	});

	test('the audit log stays masked', async () => {
		await save(['szar'], {log_full_words: false});
		const logs = await getGuildRepository().listAuditLogs({guildId: createGuildID(BigInt(guildId)), limit: 50});
		const text = JSON.stringify(
			logs.filter((log) => log.actionType === AuditLogActionType.GUILD_UPDATE).map((log) => log.changes),
		);
		expect(text).toContain('s**r (word)');
		expect(text).toContain('soverix_words_log_full_words');
		expect(text).not.toContain('szar');
	});

	test('the word filter does not stop its own log entry', async () => {
		// Every word of the entry is forbidden, in the log channel too.
		await save(['szar', 'rule', 'found', 'word', 'channel', 'filter']);
		const message = await write(await block('sz4r'));
		expect(message.authorId).toBe(senderId);
		expect(message.content).toContain('Rule: `szar`');
	});

	test('a word that the phrase bans forbid goes out masked, and no entry is lost', async () => {
		await save(['szar']);
		const job = await block('sz4r');
		phraseBlocklistCache.add('szar');
		const masked = await write(job);
		expect(masked.content).toContain('Rule: `s**r` (whole word)');
		expect(masked.content).not.toMatch(/szar|sz4r/u);
		// Only the found part is forbidden.
		phraseBlocklistCache.resetForTesting();
		phraseBlocklistCache.add('sz4r');
		expect((await write(job)).content).not.toMatch(/szar|sz4r/u);
		// Even a ban that matches the rest of the entry cannot stop it.
		phraseBlocklistCache.add('word filter');
		phraseBlocklistCache.add('s**r');
		expect((await write(job)).content).toContain('**Word filter**');
	});

	test('writes the entry of a job from an older API', async () => {
		await save(['szar']);
		const {full_rule: _rule, found: _found, outcome: _outcome, ...old} = await block('szar');
		expect((await write(old)).content).toContain('Rule: `s**r` (whole word)');
	});
});
