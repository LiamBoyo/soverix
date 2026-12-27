// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {getConfig} from '@app/api/Config';
import {EMPTY_USER_ROW} from '@app/api/database/types/UserTypes';
import {buildEnforcementNotice} from '@app/api/enforcement/EnforcementNotice';
import {createNetworkBlockError} from '@app/api/enforcement/NetworkBlockError';
import {resolveContactEmails} from '@app/api/instance/ContactEmails';
import {User} from '@app/api/models/User';
import {
	resolveAppealsEmail,
	resolveSoverixAppealsEmail,
	resolveSoverixAppealsFormUrl,
	SOVERIX_APPEALS_EMAIL_ENV,
	SOVERIX_APPEALS_FORM_URL_ENV,
} from '@app/api/soverix_appeals/SoverixAppealContact';
import {DeletionReasons} from '@fluxer/constants/src/Core';
import {UserFlags} from '@fluxer/constants/src/UserConstants';
import type {EmailConfig, EmailMessage} from '@pkgs/email/src/EmailProviderTypes';
import {EmailService} from '@pkgs/email/src/EmailService';
import {EMAIL_I18N_LOCALE_MESSAGES} from '@pkgs/email/src/email_i18n/EmailI18nLocales';
import type {EmailTemplateVariables} from '@pkgs/email/src/email_i18n/EmailI18nTypes';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

const EMAIL = 'support@appeals.example';
const FORM_URL = 'https://help.appeals.example/requests/new';

function configure(email: string, formUrl: string): void {
	vi.stubEnv(SOVERIX_APPEALS_EMAIL_ENV, email);
	vi.stubEnv(SOVERIX_APPEALS_FORM_URL_ENV, formUrl);
}

function closedAccountNotice(locale = 'en-US') {
	return buildEnforcementNotice(
		{
			type: 'legacy',
			user: new User({
				...EMPTY_USER_ROW,
				user_id: 41n as UserID,
				username: 'legacy',
				email: 'legacy@example.com',
				flags: UserFlags.DELETED,
				pending_deletion_at: new Date('2026-12-01T00:00:00.000Z'),
				deletion_reason_code: DeletionReasons.SPAM,
				deletion_scheduled_at: new Date('2026-10-01T00:00:00.000Z'),
			}),
		},
		locale,
		new Date('2026-10-14T00:00:00.000Z'),
	);
}

function networkBlock(listed: boolean, reasonCode: number | null = null) {
	const error = createNetworkBlockError(
		{ipAddress: '192.0.2.1', kind: 'permanent', expiresAt: null, reasonCode, listed},
		'en-US',
	);
	return error.data;
}

async function sendEmails(locale: string, overrides: Partial<EmailConfig> = {}): Promise<Array<EmailMessage>> {
	const sent: Array<EmailMessage> = [];
	const service = new EmailService(
		{
			enabled: true,
			fromEmail: 'noreply@example.com',
			fromName: 'Example',
			replyTo: null,
			appBaseUrl: 'https://web.example.com',
			apiBaseUrl: 'https://api.example.com',
			...resolveContactEmails(),
			soverixAppealsEmail: resolveSoverixAppealsEmail(),
			productName: 'Example',
			marketingBaseUrl: 'https://example.com',
			staticCdnBaseUrl: 'https://static.example.com',
			legalAddress: null,
			brandLogo: false,
			...overrides,
		},
		{
			sendEmail: async (message: EmailMessage) => {
				sent.push(message);
				return true;
			},
		} as unknown as ConstructorParameters<typeof EmailService>[1],
	);
	const notice = closedAccountNotice(locale);
	const variables: EmailTemplateVariables['enforcement_notice'] = {
		kind_label: 'closure',
		neutral: 'no',
		summary: notice.summary,
		effects: notice.effects.join(' '),
		rule_title: 'Spam',
		rule_url: null,
		facts: '',
		statement: null,
		how_we_decided: '',
		appeals_email: notice.appeal?.email ?? null,
		appeal_deadline: notice.appeal?.deadline ?? '',
		redress: null,
		decision_id: '1290874512349872640',
	};
	const report = {
		reportId: '1',
		publicComment: '',
		outcome: 'no_violation',
		reference: {
			target: 'user',
			concern: 'other',
			reportedAt: new Date('2026-10-24T18:12:00Z'),
			username: 'example',
			communityName: '',
			channelName: '',
		},
	} as const;
	await service.send('enforcement_notice', 'user@example.com', variables, locale);
	await service.send('report_resolved', 'user@example.com', report, locale);
	await service.send('dsa_report_resolved', 'user@example.com', report, locale);
	expect(sent).toHaveLength(3);
	return sent;
}

describe('Soverix appeal contact', () => {
	const config = getConfig();
	const selfHosted = config.instance.selfHosted;

	beforeEach(() => {
		config.instance.selfHosted = true;
		configure('', '');
	});

	afterEach(() => {
		config.instance.selfHosted = selfHosted;
		vi.unstubAllEnvs();
	});

	describe('with nothing set', () => {
		it('offers no appeal on a self-hosted instance, as upstream', async () => {
			expect(resolveAppealsEmail()).toBeNull();
			expect(closedAccountNotice().appeal).toBeNull();
			expect(networkBlock(false)).toMatchObject({appeal_email: null, appeals_supported: false});
			for (const message of await sendEmails('en-US')) {
				expect(message.text).not.toContain('If you disagree');
				expect(message.text).not.toContain('If you think we got this wrong');
				expect(message.replyTo).toBeUndefined();
			}
		});

		it('keeps the upstream addresses and response on a hosted instance', () => {
			config.instance.selfHosted = false;
			expect(closedAccountNotice().appeal).toEqual({
				email: 'appeals@fluxer.com',
				deadline: 'Nov 30, 2026',
				account_has_email: true,
			});
			expect(networkBlock(false)).toMatchObject({appeal_email: 'support@fluxer.com', appeals_supported: true});
		});
	});

	describe('with the contact set', () => {
		beforeEach(() => configure(EMAIL, FORM_URL));

		it('names both ways to appeal, with the deadline and without redress lines', () => {
			const notice = closedAccountNotice();
			expect(notice.appeal).toEqual({
				email: EMAIL,
				deadline: 'Nov 30, 2026',
				account_has_email: true,
				soverix_form_url: FORM_URL,
			});
			expect(notice.redress).toEqual([]);
		});

		it.each([
			['a plain block', false, null],
			['a block with a shown reason', false, DeletionReasons.SPAM],
			['a listed network', true, null],
		])('gives an address on the network screen for %s', (_name, listed, reasonCode) => {
			expect(networkBlock(listed, reasonCode)).toMatchObject({appeal_email: EMAIL, appeals_supported: true});
		});

		it.each(['en-US', 'hu'])('names the address in the emails and sets no reply address (%s)', async (locale) => {
			for (const message of await sendEmails(locale)) {
				expect(message.text).toContain(EMAIL);
				expect(message.replyTo).toBeUndefined();
			}
		});

		it.each([
			['en-US', 'within 60 days', 'complain to the Digital Services Coordinator in your country.'],
			[
				'hu',
				'60 napon bel\u00fcl',
				'digit\u00e1lis szolg\u00e1ltat\u00e1si koordin\u00e1tor\u00e1n\u00e1l is panaszt tehetsz.',
			],
		])(
			'names the coordinator but no dispute settlement body in the report emails (%s)',
			async (locale, days, ending) => {
				const [, ...reports] = await sendEmails(locale);
				for (const message of reports) {
					expect(message.text).toContain(EMAIL);
					expect(message.text).toContain(days);
					expect(message.text).toContain(ending);
					for (const body of [message.text, message.html ?? '']) {
						expect(body).not.toContain('dsa-dispute-resolution');
						expect(body).not.toMatch(/out-of-court|vitarendez/);
					}
				}
			},
		);

		it('drops the dispute settlement link in every language, with and without a reply address', async () => {
			for (const locale of Object.keys(EMAIL_I18N_LOCALE_MESSAGES)) {
				for (const replyTo of [null, 'reply@example.com']) {
					const [, ...reports] = await sendEmails(locale, {replyTo});
					for (const message of reports) {
						expect(message.text, locale).toMatch(/Digital Services Coordinator|koordin\u00e1tor/);
						expect(`${message.text}${message.html}`, locale).not.toContain('dsa-dispute-resolution');
					}
				}
			}
		});

		it('keeps the upstream sentence and link next to an upstream appeals address', async () => {
			const [, ...reports] = await sendEmails('en-US', {appealsEmail: 'appeals@fluxer.com'});
			for (const message of reports) {
				expect(message.text).toContain('out-of-court dispute settlement body');
				expect(message.text).toContain('https://example.com/help/dsa-dispute-resolution');
			}
		});

		it('leaves the contacts behind billing, replies and errors alone', () => {
			expect(resolveContactEmails()).toEqual({
				appealsEmail: null,
				privacyEmail: null,
				safetyEmail: null,
				supportEmail: null,
			});
		});

		it('gives way to the upstream address on a hosted instance', () => {
			config.instance.selfHosted = false;
			expect(resolveAppealsEmail()).toBe('appeals@fluxer.com');
			expect(networkBlock(false)).toMatchObject({appeal_email: 'support@fluxer.com'});
		});
	});

	it('offers the email address alone, but never the form alone', () => {
		configure(EMAIL, '');
		expect(closedAccountNotice().appeal).not.toHaveProperty('soverix_form_url');
		configure('', FORM_URL);
		expect(closedAccountNotice().appeal).toBeNull();
	});

	it('ignores values that are not valid', () => {
		configure('support', 'javascript:alert(1)');
		expect(resolveSoverixAppealsEmail()).toBeNull();
		expect(resolveSoverixAppealsFormUrl()).toBeNull();
		configure('a@b.example>', 'http://help.appeals.example');
		expect(resolveSoverixAppealsEmail()).toBeNull();
		expect(resolveSoverixAppealsFormUrl()).toBeNull();
	});
});
