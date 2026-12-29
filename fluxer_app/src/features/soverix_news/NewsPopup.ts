// SPDX-License-Identifier: AGPL-3.0-or-later

import {Logger} from '@app/features/platform/utils/AppLogger';
import News from '@app/features/soverix_news/News';
import {NewsApi} from '@app/features/soverix_news/NewsApi';
import {openNewsModal} from '@app/features/soverix_news/NewsModal';
import ModalState from '@app/features/ui/state/Modal';
import VoiceRuntime from '@app/features/voice/engine/VoiceRuntime';
import {isEditableTarget} from '@app/features/voice/presentation/EditableFocus';
import PresentedIncomingCall from '@app/features/voice/state/PresentedIncomingCall';

const logger = new Logger('NewsPopup');
/** Past this the app is in use, and only the dot is left. */
const WAIT_MS = 2 * 60_000;
/** A voice call that comes back after a restart needs a moment, and so does the user. */
const SETTLE_MS = 3_000;
const CHECK_MS = 1_000;
const TYPING_PAUSE_MS = 10_000;

let stop: (() => void) | null = null;

const inCall = () => VoiceRuntime.inCall || VoiceRuntime.channelId !== null || PresentedIncomingCall.channelId !== null;

/** The message box has the focus right after start, so only a text in it counts. */
function hasTextInFocus(): boolean {
	const element = document.activeElement;
	if (!isEditableTarget(element)) return false;
	if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) return element.value !== '';
	return (element?.textContent ?? '').trim() !== '';
}

const isFree = (typedAt: number) =>
	!inCall() &&
	!ModalState.hasModalOpen() &&
	document.visibilityState === 'visible' &&
	document.hasFocus() &&
	Date.now() - typedAt >= TYPING_PAUSE_MS &&
	!hasTextInFocus();

/**
 * Opens the window by itself once after start, as soon as the user is not busy. The API has the last word: it knows
 * when a window opened on any device of the user.
 */
export function startNewsPopup(): void {
	stopNewsPopup();
	let typedAt = 0;
	let asking = false;
	const startedAt = Date.now();
	const onType = (event: Event) => {
		if (isEditableTarget(event.target)) typedAt = Date.now();
	};
	const wanted = () => News.hasUnread && News.autoShow;
	const check = async () => {
		if (asking) return;
		if (!wanted() || Date.now() - startedAt > WAIT_MS) return finish();
		if (Date.now() - startedAt < SETTLE_MS || !isFree(typedAt)) return;
		asking = true;
		try {
			// Free again after the answer: a call can come in between. The turn is lost then, the dot stays.
			if ((await NewsApi.takePopup()) && stop === finish && wanted() && isFree(typedAt)) openNewsModal('popup');
		} catch (error) {
			logger.warn('Could not ask whether the news can open', error);
		} finally {
			if (stop === finish) finish();
		}
	};
	const timer = setInterval(() => void check(), CHECK_MS);
	const finish = () => {
		clearInterval(timer);
		window.removeEventListener('keydown', onType, true);
		window.removeEventListener('input', onType, true);
		if (stop === finish) stop = null;
	};
	window.addEventListener('keydown', onType, true);
	window.addEventListener('input', onType, true);
	stop = finish;
}

export function stopNewsPopup(): void {
	stop?.();
}
