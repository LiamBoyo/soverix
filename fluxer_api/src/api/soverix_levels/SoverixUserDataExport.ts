// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {soverixGuildTagRepository as guildTags} from '@app/api/soverix_guild_tags/SoverixGuildTagRepository';
import {exportSoverixLevelData} from '@app/api/soverix_levels/SoverixLevelService';
import {soverixTypingStyleRepository as typingStyles} from '@app/api/soverix_typing_style/SoverixTypingStyleRepository';
import {parseSoverixTypingStyle} from '@app/api/soverix_typing_style/SoverixTypingStyleService';

/*
 * What the Soverix features keep about a user, for the data export (HarvestUserData). One file per feature
 * under soverix/, only when there is something to tell.
 */
export async function collectSoverixUserData(userId: UserID): Promise<Array<{name: string; data: unknown}>> {
	const [levels, typingStyle, tagSelection] = await Promise.all([
		exportSoverixLevelData(userId),
		typingStyles.getRow(userId),
		guildTags.getSelection(userId),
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
	return files;
}
