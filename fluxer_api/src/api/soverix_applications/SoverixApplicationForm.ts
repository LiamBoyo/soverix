// SPDX-License-Identifier: AGPL-3.0-or-later

import {createInviteCode, type GuildID, type UserID, vanityCodeToInviteCode} from '@app/api/BrandedTypes';
import type {InviteService} from '@app/api/invite/InviteService';
import {getGuildDiscoveryRepository, getGuildRepository} from '@app/api/middleware/ServiceSingletons';
import type {Guild} from '@app/api/models/Guild';
import type {Invite} from '@app/api/models/Invite';
import type {User} from '@app/api/models/User';
import {describeSoverixReaders} from '@app/api/soverix_applications/SoverixApplicationAccess';
import {applicationFormUnavailableError} from '@app/api/soverix_applications/SoverixApplicationErrors';
import {isSoverixSingleCommunity} from '@app/api/soverix_applications/SoverixApplicationGate';
import {getSoverixOffer, saveSoverixOffer} from '@app/api/soverix_applications/SoverixApplicationOffers';
import {
	soverixApplicationRepository as applications,
	readSoverixQuestions,
	type SoverixApplicationGuildRow,
	type SoverixApplicationRow,
} from '@app/api/soverix_applications/SoverixApplicationRepository';
import {
	describeSoverixApplicationGuild,
	describeSoverixOwnApplication,
} from '@app/api/soverix_applications/SoverixApplicationState';
import {getSoverixOnboardingImage} from '@app/api/soverix_onboarding/SoverixOnboardingImage';
import {soverixOnboardingRepository as onboarding} from '@app/api/soverix_onboarding/SoverixOnboardingRepository';
import {hasSoverixRules, readSoverixOnboardingSections} from '@app/api/soverix_onboarding/SoverixOnboardingSections';
import {isSoverixHomeTextBlocked} from '@app/api/soverix_server_home/SoverixServerHomeContent';
import {DiscoveryApplicationStatus} from '@fluxer/constants/src/DiscoveryConstants';
import {GuildFeatures, JoinSourceTypes} from '@fluxer/constants/src/GuildConstants';
import {SOVERIX_APPLICATION_MAX_OPEN_PER_GUILD} from '@fluxer/constants/src/SoverixApplicationConstants';
import type {SoverixApplicationForm} from '@fluxer/schema/src/domains/guild/SoverixApplicationSchemas';

/** Who gets to see the form of a community, and what is in it. A bare guild id is not enough. */

export interface SoverixFormAccess {
	/** Sending the application uses it up. null: they came without one. */
	invite: Invite | null;
	source: number;
}

export interface SoverixFormContext {
	guild: Guild;
	settings: SoverixApplicationGuildRow;
	access: SoverixFormAccess;
	application: SoverixApplicationRow | null;
}

type Invites = Pick<InviteService, 'findInvite'>;

async function findUsableInvite(invites: Invites, code: string): Promise<Invite | null> {
	const invite = await invites.findInvite(createInviteCode(code));
	return invite?.guildId && (invite.maxUses === 0 || invite.uses < invite.maxUses) ? invite : null;
}

async function findAccess(
	invites: Invites,
	guild: Guild,
	userId: UserID,
	invite: Invite | null,
	application: SoverixApplicationRow | null,
): Promise<SoverixFormAccess | null> {
	const byInvite = (found: Invite): SoverixFormAccess => {
		const isVanity = guild.vanityUrlCode !== null && found.code === vanityCodeToInviteCode(guild.vanityUrlCode);
		return {invite: found, source: isVanity ? JoinSourceTypes.VANITY_URL : JoinSourceTypes.INSTANT_INVITE};
	};
	if (invite?.guildId === guild.id) return byInvite(invite);
	const offer = await getSoverixOffer(userId, guild.id);
	if (offer) {
		if (offer.invite === null) return {invite: null, source: offer.source};
		const offered = await findUsableInvite(invites, offer.invite);
		if (offered?.guildId === guild.id) return byInvite(offered);
	}
	if (application) return {invite: null, source: application.join_source};
	const listing = await getGuildDiscoveryRepository().findByGuildId(guild.id);
	const listed = listing?.status === DiscoveryApplicationStatus.APPROVED;
	return listed ? {invite: null, source: JoinSourceTypes.DISCOVERY} : null;
}

/** Throws when there is no form for this user. */
export async function openSoverixForm(
	invites: Invites,
	user: User,
	request: {invite?: string | null; guildId?: GuildID},
): Promise<SoverixFormContext> {
	const invite = request.invite ? await findUsableInvite(invites, request.invite) : null;
	const guildId = request.guildId ?? invite?.guildId;
	if (!guildId || user.isBot) throw applicationFormUnavailableError();
	const [guild, settings, application] = await Promise.all([
		getGuildRepository().findUnique(guildId),
		applications.getGuild(guildId),
		applications.get(guildId, user.id),
	]);
	if (!guild || !settings?.enabled || (await isSoverixSingleCommunity(guildId))) {
		throw applicationFormUnavailableError();
	}
	const access = await findAccess(invites, guild, user.id, invite, application);
	if (!access) throw applicationFormUnavailableError();
	return {guild, settings, access, application};
}

/** Why nobody can apply at the moment. */
export async function findSoverixPause(guild: Guild): Promise<SoverixApplicationForm['paused']> {
	if (!(await applications.isEnabled())) return 'instance';
	if (guild.features.has(GuildFeatures.RAID_DETECTED)) return 'raid';
	if (guild.features.has(GuildFeatures.INVITES_DISABLED)) return 'invites';
	const open = (await applications.list(guild.id)).filter(({status}) => status === 'open');
	return open.length >= SOVERIX_APPLICATION_MAX_OPEN_PER_GUILD ? 'full' : null;
}

/** The introduction and the rules of the onboarding. Applicants read them before they become members. */
export async function readSoverixFormTexts(
	guildId: GuildID,
): Promise<Pick<SoverixApplicationForm, 'intro' | 'image' | 'rules' | 'rules_version'>> {
	const row = await onboarding.getGuild(guildId);
	if (!row?.enabled || !(await onboarding.isEnabled())) {
		return {intro: null, image: null, rules: [], rules_version: null};
	}
	const allowed = (text: string | undefined) => (text && !isSoverixHomeTextBlocked(text) ? text : '');
	const sections = readSoverixOnboardingSections(row).filter(({enabled}) => enabled);
	const intro = sections.find(({type}) => type === 'intro');
	const rules = hasSoverixRules(row) ? sections.find(({type}) => type === 'rules')?.rules : undefined;
	const [title, text] = [allowed(intro?.title), allowed(intro?.text)];
	return {
		intro: title || text ? {title, text} : null,
		image: intro ? await getSoverixOnboardingImage(guildId) : null,
		rules: (rules ?? []).filter((rule) => allowed(rule.title) && (!rule.text || allowed(rule.text))),
		rules_version: rules ? row.rules_version : null,
	};
}

export async function getSoverixForm(
	invites: Invites,
	user: User,
	request: {invite?: string; guildId?: GuildID},
): Promise<SoverixApplicationForm> {
	const {guild, settings, application} = await openSoverixForm(invites, user, request);
	const offer = await getSoverixOffer(user.id, guild.id);
	if (offer && !offer.seen) await saveSoverixOffer(user.id, guild.id, {...offer, seen: true});
	const [paused, texts, readers] = await Promise.all([
		findSoverixPause(guild),
		readSoverixFormTexts(guild.id),
		describeSoverixReaders(guild.id, settings),
	]);
	return {
		guild: describeSoverixApplicationGuild(guild),
		paused,
		...texts,
		form_version: settings.form_version,
		questions: readSoverixQuestions(settings),
		readers,
		application: application && (await describeSoverixOwnApplication(application, guild, settings)),
	};
}
