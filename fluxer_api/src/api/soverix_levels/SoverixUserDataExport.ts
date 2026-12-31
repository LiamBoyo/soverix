// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {exportSoverixApplications} from '@app/api/soverix_applications/SoverixApplicationService';
import {exportSoverixCases} from '@app/api/soverix_automation/SoverixCaseRetention';
import {soverixGuildTagRepository as guildTags} from '@app/api/soverix_guild_tags/SoverixGuildTagRepository';
import {exportSoverixLevelData} from '@app/api/soverix_levels/SoverixLevelService';
import {exportSoverixNewsData} from '@app/api/soverix_news/SoverixNewsService';
import {exportSoverixOnboarding} from '@app/api/soverix_onboarding/SoverixOnboardingService';
import {exportSoverixHomeActivity, exportSoverixHomePerson} from '@app/api/soverix_server_home/SoverixServerHomePeople';
import {soverixTypingStyleRepository as typingStyles} from '@app/api/soverix_typing_style/SoverixTypingStyleRepository';
import {parseSoverixTypingStyle} from '@app/api/soverix_typing_style/SoverixTypingStyleService';

/*
 * What the Soverix features keep about a user, for the data export (HarvestUserData). One file per feature
 * under soverix/, only when there is something to tell.
 */
export async function collectSoverixUserData(userId: UserID): Promise<Array<{name: string; data: unknown}>> {
	const [levels, typingStyle, tagSelection, cases, homeActivity, homePerson, newsData, onboarding, applications] =
		await Promise.all([
			exportSoverixLevelData(userId),
			typingStyles.getRow(userId),
			guildTags.getSelection(userId),
			exportSoverixCases(userId),
			exportSoverixHomeActivity(userId),
			exportSoverixHomePerson(userId),
			exportSoverixNewsData(userId),
			exportSoverixOnboarding(userId),
			exportSoverixApplications(userId),
		]);
	const files: Array<{name: string; data: unknown}> = [];
	if (levels) files.push({name: 'soverix/levels.json', data: levels});
	if (typingStyle) {
		files.push({
			name: 'soverix/typing_style.json',
			data: {
				style: parseSoverixTypingStyle(typingStyle.style),
				show_others: typingStyle.show_others,
				updated_at: typingStyle.updated_at.toISOString(),
			},
		});
	}
	if (tagSelection) {
		files.push({
			name: 'soverix/guild_tag.json',
			data: {guild_id: tagSelection.guild_id.toString(), selected_at: tagSelection.selected_at.toISOString()},
		});
	}
	if (cases.length > 0) files.push({name: 'soverix/moderation_cases.json', data: cases});
	if (homeActivity.length > 0) files.push({name: 'soverix/server_home_activity.json', data: homeActivity});
	if (homePerson) files.push({name: 'soverix/server_home.json', data: homePerson});
	if (newsData) files.push({name: 'soverix/news.json', data: newsData});
	if (onboarding.length > 0) files.push({name: 'soverix/onboarding.json', data: onboarding});
	if (applications.length > 0) files.push({name: 'soverix/applications.json', data: applications});
	return files;
}
