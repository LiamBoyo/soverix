// SPDX-License-Identifier: AGPL-3.0-or-later

import * as MessageCommands from '@app/features/messaging/commands/MessageCommands';
import SessionManager from '@app/features/platform/state/AuthSession';
import {levelLabel, levelText} from '@app/features/soverix_levels/LevelMessages';
import {ProfileLevels} from '@app/features/soverix_levels/ProfileLevels';
import {RankCards, rankLinkOf} from '@app/features/soverix_levels/RankCard';
import * as ToastCommands from '@app/features/ui/commands/ToastCommands';
import type {Message as WireMessage} from '@fluxer/schema/src/domains/message/MessageResponseSchemas';
import type {SoverixLevelUpEvent} from '@fluxer/schema/src/domains/user/SoverixLevelSchemas';

/** Long enough to read and to take a screenshot; a click closes it sooner. */
const LEVEL_UP_TOAST_MS = 8000;

/**
 * SOVERIX_LEVEL_UP: only the user's own sessions get it, only in "on" mode and only when they asked for it. A
 * toast; nothing is posted to a channel.
 */
export function handleSoverixLevelUp(data: unknown): void {
	const event = data as Partial<SoverixLevelUpEvent> | null;
	if (!event || typeof event.level !== 'number') return;
	const userId = SessionManager.userId;
	if (userId) {
		ProfileLevels.forget(userId);
		RankCards.forget(userId);
	}
	ToastCommands.createToast({
		type: 'success',
		children: `${levelText('levelUp')} ${levelLabel(event.level)}`,
		timeout: LEVEL_UP_TOAST_MS,
	});
}

/**
 * /rank and /rank <user>: an answer only the user sees, drawn as a live rank card under a local system message.
 * The card itself tells when someone's level is not public.
 */
export function showRankCard(
	channelId: string,
	userId: string,
	createSystemMessage: (channelId: string, content: string) => {toJSON(): WireMessage},
): void {
	RankCards.ensure(userId, true);
	MessageCommands.createOptimistic(channelId, createSystemMessage(channelId, rankLinkOf(userId)).toJSON());
}
