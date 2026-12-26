// SPDX-License-Identifier: AGPL-3.0-or-later

import {createInviteCode, type GuildID} from '@app/api/BrandedTypes';
import {getInviteRepository} from '@app/api/middleware/ServiceSingletons';
import {
	isSoverixAlwaysAllowed,
	isSoverixHostIn,
	type SoverixInviteLink,
	type SoverixLink,
	type SoverixPageLink,
	soverixHostLookalike,
} from '@app/api/soverix_automation/SoverixProtectionLinks';
import type {SoverixWordFilterAction} from '@fluxer/constants/src/SoverixWordFilterConstants';
import type {
	SoverixProtectionLinkReason,
	SoverixProtectionLinkResult,
	SoverixProtectionSettings,
} from '@fluxer/schema/src/domains/guild/SoverixProtectionSchemas';

/** From the weakest to the strongest. When a message breaks several rules, the strongest action happens. */
export const SOVERIX_ACTION_SEVERITY: ReadonlyArray<SoverixWordFilterAction> = ['log', 'block', 'warn', 'timeout'];

/** More different invites than this in one message are not looked up: the rest counts as foreign. */
const MAX_LOOKUPS = 20;

type LinkSettings = Pick<SoverixProtectionSettings, 'invites' | 'pages' | 'blocked' | 'allowed' | 'partners'>;

/** The community that a Soverix invite leads to. Null when there is no such invite. */
export async function findSoverixInviteGuild(code: string): Promise<{guildId: GuildID | null} | null> {
	const invites = getInviteRepository();
	const lower = code.toLowerCase();
	// The order of upstream: vanity codes are lower case.
	const invite =
		(await invites.findUnique(createInviteCode(code))) ??
		(lower === code ? null : await invites.findUnique(createInviteCode(lower)));
	return invite && {guildId: invite.guildId};
}

/** The link rules of one community, ready to be used on many messages. */
export class SoverixLinkRules {
	private readonly blocked: ReadonlySet<string>;
	private readonly blockedLookalikes: ReadonlySet<string>;
	private readonly allowed: ReadonlySet<string>;
	private readonly partners: ReadonlySet<string>;

	constructor(private readonly settings: LinkSettings) {
		const blocked = settings.blocked.map(({domain}) => domain);
		this.blocked = new Set(blocked);
		this.blockedLookalikes = new Set(blocked.map(soverixHostLookalike));
		this.allowed = new Set(settings.allowed.map(({domain}) => domain));
		this.partners = new Set(settings.partners.map(({platform, value}) => `${platform}:${value}`));
	}

	/** Whether a rule can stop anything. Without one no text is read. */
	get active(): boolean {
		const {invites, pages} = this.settings;
		return invites.enabled || (pages.enabled && (pages.mode === 'allowlist' || this.blocked.size > 0));
	}

	private judgePage(host: string, explicit: boolean): [stopped: boolean, reason: SoverixProtectionLinkReason] {
		const {enabled, mode} = this.settings.pages;
		if (!enabled) return [false, 'off'];
		if (mode === 'blocklist') {
			if (isSoverixHostIn(host, this.blocked)) return [true, 'listed'];
			const isLookalike = isSoverixHostIn(soverixHostLookalike(host), this.blockedLookalikes);
			return isLookalike ? [true, 'lookalike'] : [false, 'not_listed'];
		}
		if (isSoverixAlwaysAllowed(host)) return [false, 'always'];
		if (isSoverixHostIn(host, this.allowed)) return [false, 'listed'];
		return [explicit, 'not_listed'];
	}

	private async judgeInvite(
		{platform, code}: SoverixInviteLink,
		guildId: GuildID,
		mayLookUp: () => boolean,
	): Promise<[stopped: boolean, reason: SoverixProtectionLinkReason]> {
		if (platform !== 'soverix') {
			return this.partners.has(`${platform}:${code}`) ? [false, 'partner'] : [true, 'foreign'];
		}
		if (!mayLookUp()) return [true, 'foreign'];
		const invite = await findSoverixInviteGuild(code);
		if (!invite) return [true, 'unknown'];
		if (invite.guildId === guildId) return [false, 'own'];
		const isPartner = invite.guildId !== null && this.partners.has(`soverix:${invite.guildId}`);
		return isPartner ? [false, 'partner'] : [true, 'foreign'];
	}

	/** What happens to each link. An invite that the invite rule lets through is no page any more. */
	async judge(links: ReadonlyArray<SoverixLink>, guildId: GuildID): Promise<Array<SoverixProtectionLinkResult>> {
		let lookups = 0;
		const mayLookUp = () => ++lookups <= MAX_LOOKUPS;
		const results: Array<SoverixProtectionLinkResult> = [];
		const page = ({host, explicit}: Pick<SoverixPageLink, 'host' | 'explicit'>) => {
			const [stopped, reason] = this.judgePage(host, explicit);
			return {kind: 'pages' as const, text: host, platform: null, stopped, reason};
		};
		for (const link of links) {
			if (link.kind === 'pages') {
				results.push(page(link));
			} else if (this.settings.invites.enabled) {
				const [stopped, reason] = await this.judgeInvite(link, guildId, mayLookUp);
				const {platform, host, code} = link;
				const text = host === 'soverix:' ? `soverix://invite/${code}` : `${host}/${code}`;
				results.push({kind: 'invites', text, platform, stopped, reason});
			} else if (link.host !== 'soverix:') {
				// Then it is a link like any other.
				results.push(page({host: link.host, explicit: true}));
			}
		}
		return results;
	}
}
