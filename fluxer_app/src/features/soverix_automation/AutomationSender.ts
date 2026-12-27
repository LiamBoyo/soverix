// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Channel} from '@app/features/channel/models/Channel';
import {ChannelTypes} from '@fluxer/constants/src/ChannelConstants';
import type {SoverixAutomationSender} from '@fluxer/schema/src/domains/guild/SoverixAutomationSchemas';
import {observable} from 'mobx';

/*
 * The account that writes the messages of the automation, as the API told it. A store of its own without other
 * imports: the user tags read it. Only the id counts, a name can be taken by anyone.
 */
const sender = observable.box<SoverixAutomationSender | null>(null, {deep: false});

/** The same in every language. */
export const AUTOMATION_TAG = 'AUTO';

/** null: the system account of the instance writes. */
export const getAutomationSender = (): SoverixAutomationSender | null => sender.get();

export const setAutomationSender = (next: SoverixAutomationSender | null): void => sender.set(next);

export const isAutomationSender = (userId: string | undefined): boolean =>
	userId !== undefined && sender.get()?.id === userId;

export const isAutomationSenderDm = (channel: Channel): boolean =>
	channel.type === ChannelTypes.DM && channel.recipientIds.some(isAutomationSender);
