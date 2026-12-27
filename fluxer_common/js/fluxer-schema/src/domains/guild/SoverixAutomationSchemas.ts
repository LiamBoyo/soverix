// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	SOVERIX_AUTOMATION_MODULES,
	SOVERIX_AUTOMATION_TEXT_MAX_LENGTH,
	type SoverixAutomationModule,
} from '@fluxer/constants/src/SoverixAutomationConstants';
import {SnowflakeType} from '@fluxer/schema/src/primitives/SchemaPrimitives';
import {z} from 'zod';

const MessageModuleRequest = z.object({
	enabled: z.boolean(),
	channel_id: SnowflakeType.nullable(),
	text: z.string().trim().max(SOVERIX_AUTOMATION_TEXT_MAX_LENGTH),
});

/** A missing module stays as it is. */
export const SoverixAutomationUpdateRequest = z.object({
	welcome: MessageModuleRequest.optional(),
	goodbye: MessageModuleRequest.optional(),
});
export type SoverixAutomationUpdateRequest = z.infer<typeof SoverixAutomationUpdateRequest>;
/** What a client sends: snowflakes as strings. */
export type SoverixAutomationUpdateBody = z.input<typeof SoverixAutomationUpdateRequest>;

/** Sends the text once, as if the caller had just joined or left. Works before it is saved or turned on. */
export const SoverixAutomationTestRequest = z.object({
	module: z.enum(SOVERIX_AUTOMATION_MODULES),
	channel_id: SnowflakeType.nullable(),
	text: MessageModuleRequest.shape.text,
});
export type SoverixAutomationTestRequest = z.infer<typeof SoverixAutomationTestRequest>;
export type SoverixAutomationTestBody = z.input<typeof SoverixAutomationTestRequest>;

export const SoverixAutomationTestParam = z.object({guild_id: SnowflakeType, message_id: SnowflakeType});

/** Staff only. null: the system account of the instance. */
export const SoverixAutomationSenderRequest = z.object({user_id: SnowflakeType.nullable()});

/** The account that writes the messages of the automation. */
export interface SoverixAutomationSender {
	id: string;
	name: string;
}

export type SoverixAutomationSenderProblem = 'missing' | 'deleted' | 'disabled' | 'not_system';

/** For the Admin Panel. */
export interface SoverixAutomationSenderState {
	id: string;
	name: string | null;
	/** While there is one, the system account of the instance writes. */
	problem: SoverixAutomationSenderProblem | null;
	/** Somebody made a new token for the bot, and could write with it. */
	has_token: boolean;
}

export interface SoverixAutomationTestResponse {
	message_id: string;
}

export interface SoverixAutomationMessageModule {
	enabled: boolean;
	channel_id: string | null;
	text: string;
}

export interface SoverixAutomationWarning {
	module: SoverixAutomationModule;
	/**
	 * channel_missing: the channel is gone or cannot hold messages, nothing is sent.
	 * channel_hidden: @everyone cannot see the channel.
	 * link_missing / link_hidden: the same for a channel the text links to.
	 */
	code: 'channel_missing' | 'channel_hidden' | 'link_missing' | 'link_hidden';
	channel_id: string;
}

export interface SoverixAutomationSettingsResponse {
	welcome: SoverixAutomationMessageModule;
	goodbye: SoverixAutomationMessageModule;
	warnings: Array<SoverixAutomationWarning>;
}
