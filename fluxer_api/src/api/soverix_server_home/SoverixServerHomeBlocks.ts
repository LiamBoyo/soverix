// SPDX-License-Identifier: AGPL-3.0-or-later

import type {SoverixHomeRow} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import {
	isSoverixHomeBlockType,
	SOVERIX_HOME_BLOCK_TYPES,
	type SoverixHomeBlockType,
} from '@fluxer/constants/src/SoverixServerHomeConstants';
import type {SoverixHomeBlock} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';

/*
 * The blocks of a page are one JSON list, in the order of the page. A new kind of block needs no new column. An API
 * that does not know a kind (after a rollback) keeps it in the list and shows nothing of it.
 */

export type SoverixHomeStoredBlock = SoverixHomeBlock & {enabled: boolean};

interface UnknownBlock {
	type: string;
	enabled: boolean;
}

const isKnown = (block: SoverixHomeStoredBlock | UnknownBlock): block is SoverixHomeStoredBlock =>
	isSoverixHomeBlockType(block.type);

/** What the block has when nothing is written in it yet. */
function emptyBlock(type: SoverixHomeBlockType, enabled: boolean): SoverixHomeStoredBlock {
	if (type === 'notice') return {type, enabled, text: ''};
	if (type === 'links') return {type, enabled, links: []};
	return {type, enabled};
}

function readStored(row: SoverixHomeRow | null): Array<SoverixHomeStoredBlock | UnknownBlock> {
	return row ? JSON.parse(row.blocks) : [];
}

/** Every known block. A kind that is newer than the page starts turned off, at the end. */
export function readSoverixHomeBlocks(row: SoverixHomeRow | null): Array<SoverixHomeStoredBlock> {
	const stored = readStored(row).filter(isKnown);
	const missing = SOVERIX_HOME_BLOCK_TYPES.filter((type) => !stored.some((block) => block.type === type));
	return [
		...stored.map((block) => ({...emptyBlock(block.type, block.enabled), ...block})),
		...missing.map((type) => emptyBlock(type, row === null)),
	];
}

/** The new list as JSON. Unknown blocks go to the end, they are never lost. */
export function writeSoverixHomeBlocks(row: SoverixHomeRow | null, blocks: Array<SoverixHomeStoredBlock>): string {
	return JSON.stringify([...blocks, ...readStored(row).filter((block) => !isKnown(block))]);
}

/** Whether the page is on and shows this block. */
export function isSoverixHomeBlockOn(row: SoverixHomeRow | null, type: SoverixHomeBlockType): row is SoverixHomeRow {
	return row?.enabled === true && readSoverixHomeBlocks(row).some((block) => block.type === type && block.enabled);
}
