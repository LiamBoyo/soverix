// SPDX-License-Identifier: AGPL-3.0-or-later

/*
 * The API stores channel links as <#id>. The editor shows them as {#name}, so the text stays readable.
 * A name that is not unique stays <#id>, which works too.
 */

export interface LinkableChannel {
	id: string;
	name: string;
}

function uniqueNames(channels: ReadonlyArray<LinkableChannel>): Map<string, string> {
	const ids = new Map<string, string>();
	const repeated = new Set<string>();
	for (const {id, name} of channels) {
		if (ids.has(name)) repeated.add(name);
		ids.set(name, id);
	}
	for (const name of repeated) ids.delete(name);
	return ids;
}

export function channelLinkText(channel: LinkableChannel, channels: ReadonlyArray<LinkableChannel>): string {
	const readable = uniqueNames(channels).has(channel.name) && !/[{}]/u.test(channel.name);
	return readable ? `{#${channel.name}}` : `<#${channel.id}>`;
}

export function toEditorText(stored: string, channels: ReadonlyArray<LinkableChannel>): string {
	// eslint-disable-next-line fluxer/no-message-syntax-scan -- an editor template, every link must be found
	return stored.replace(/<#(\d{1,20})>/gu, (link, id: string) => {
		const channel = channels.find((candidate) => candidate.id === id);
		return channel ? channelLinkText(channel, channels) : link;
	});
}

export function toStoredText(
	editor: string,
	channels: ReadonlyArray<LinkableChannel>,
): {text: string; unknown: string | null} {
	const ids = uniqueNames(channels);
	let unknown: string | null = null;
	const text = editor.replace(/\{#([^{}]+)\}/gu, (link, name: string) => {
		const id = ids.get(name.trim());
		if (id) return `<#${id}>`;
		unknown ??= link;
		return link;
	});
	return {text: text.trim(), unknown};
}
