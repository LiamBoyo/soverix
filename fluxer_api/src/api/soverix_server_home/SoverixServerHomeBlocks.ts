// SPDX-License-Identifier: AGPL-3.0-or-later

import type {SoverixHomeRow} from '@app/api/soverix_server_home/SoverixServerHomeRepository';
import {
	isSoverixHomeBlockType,
	SOVERIX_HOME_BLOCK_TYPES,
	SOVERIX_HOME_OPTIONAL_BLOCKS,
	type SoverixHomeBlockType,
} from '@fluxer/constants/src/SoverixServerHomeConstants';
import type {SoverixHomeBlock} from '@fluxer/schema/src/domains/guild/SoverixServerHomeSchemas';

/*
 * The blocks of a page are one JSON list, in the order of the page. A new kind of block needs no new column. An API
 * that does not know a kind (after a rollback) keeps it in the list and shows nothing of it.
 */

export interface SoverixHomeStoredTeamMember {
	entry_id: string;
	/** null: left the community or the team. The entry stays until somebody removes it, without a trace of who it was. */
	user_id: string | null;
	title: string;
	/** Whoever joined after this (in ms) is not meant: the entry is from an earlier membership. */
	added_at: number;
	/** Whether the member was told, or added themselves. */
	notified: boolean;
}

export type SoverixHomeStoredBlock = Omit<SoverixHomeBlock, 'team'> & {
	enabled: boolean;
	/** Only in the team block. It has user IDs: never send it as it is. */
	team_members?: Array<SoverixHomeStoredTeamMember>;
};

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
	if (type === 'team') return {type, enabled, team_members: []};
	if (type === 'contact') return {type, enabled, email: null, profiles: []};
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
		...missing.map((type) => emptyBlock(type, row === null && !SOVERIX_HOME_OPTIONAL_BLOCKS.has(type))),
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

export const readSoverixHomeTeam = (row: SoverixHomeRow | null): Array<SoverixHomeStoredTeamMember> =>
	readSoverixHomeBlocks(row).find(({type}) => type === 'team')?.team_members ?? [];

/** The row with every member of the team changed. */
export function mapSoverixHomeTeam(
	row: SoverixHomeRow,
	change: (member: SoverixHomeStoredTeamMember) => SoverixHomeStoredTeamMember,
): SoverixHomeRow {
	const blocks = readSoverixHomeBlocks(row).map((block) =>
		block.team_members ? {...block, team_members: block.team_members.map(change)} : block,
	);
	return {...row, blocks: writeSoverixHomeBlocks(row, blocks)};
}
