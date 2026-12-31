// SPDX-License-Identifier: AGPL-3.0-or-later

import {GuildAuditLogController} from '@app/api/guild/controllers/GuildAuditLogController';
import {GuildBaseController} from '@app/api/guild/controllers/GuildBaseController';
import {GuildChannelController} from '@app/api/guild/controllers/GuildChannelController';
import {GuildDiscoveryController} from '@app/api/guild/controllers/GuildDiscoveryController';
import {GuildEmojiController} from '@app/api/guild/controllers/GuildEmojiController';
import {GuildMemberController} from '@app/api/guild/controllers/GuildMemberController';
import {GuildMemberSearchController} from '@app/api/guild/controllers/GuildMemberSearchController';
import {GuildRoleController} from '@app/api/guild/controllers/GuildRoleController';
import {GuildSelfAssignableRoleController} from '@app/api/guild/controllers/GuildSelfAssignableRoleController';
import {GuildSoundboardController} from '@app/api/guild/controllers/GuildSoundboardController';
import {GuildStickerController} from '@app/api/guild/controllers/GuildStickerController';
import {GuildVisitController} from '@app/api/guild/controllers/GuildVisitController';
import {SoverixApplicationController} from '@app/api/soverix_applications/SoverixApplicationController';
import {SoverixAutomationController} from '@app/api/soverix_automation/SoverixAutomationController';
import {SoverixCaseController} from '@app/api/soverix_automation/SoverixCaseController';
import {SoverixBirthdayController} from '@app/api/soverix_birthday/SoverixBirthdayController';
import {SoverixGuildTagController} from '@app/api/soverix_guild_tags/SoverixGuildTagController';
import {SoverixLevelController} from '@app/api/soverix_levels/SoverixLevelController';
import {SoverixNewsController} from '@app/api/soverix_news/SoverixNewsController';
import {SoverixOnboardingController} from '@app/api/soverix_onboarding/SoverixOnboardingController';
import {SoverixServerHomeController} from '@app/api/soverix_server_home/SoverixServerHomeController';
import {SoverixTypingStyleController} from '@app/api/soverix_typing_style/SoverixTypingStyleController';
import type {HonoApp} from '@app/api/types/HonoEnv';

export function GuildController(app: HonoApp) {
	GuildBaseController(app);
	GuildMemberController(app);
	GuildMemberSearchController(app);
	GuildRoleController(app);
	GuildSelfAssignableRoleController(app);
	GuildChannelController(app);
	GuildEmojiController(app);
	GuildStickerController(app);
	GuildSoundboardController(app);
	GuildAuditLogController(app);
	GuildDiscoveryController(app);
	GuildVisitController(app);
	SoverixApplicationController(app);
	SoverixAutomationController(app);
	SoverixBirthdayController(app);
	SoverixCaseController(app);
	SoverixGuildTagController(app);
	SoverixLevelController(app);
	SoverixNewsController(app);
	SoverixServerHomeController(app);
	SoverixOnboardingController(app);
	SoverixTypingStyleController(app);
}
