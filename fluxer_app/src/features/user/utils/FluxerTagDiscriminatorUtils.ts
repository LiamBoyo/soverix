// SPDX-License-Identifier: AGPL-3.0-or-later

import RuntimeConfig from '@app/features/app/state/RuntimeConfig';
import {TagStyles} from '@fluxer/constants/src/AccountIdentityConstants';
import {msg} from '@lingui/core/macro';

// Soverix: #0000 is reserved for staff-flagged accounts; the api enforces it too. See the Soverix rules in CLAUDE.md.
export const DISCRIMINATOR_0000_RESERVED_DESCRIPTOR = msg({
	message: 'The #0000 tag is reserved for Soverix staff.',
	comment:
		'Shown on the Plutonium page tag footnote and as an error in the tag change modal. Keep #0000 and Soverix unchanged.',
});

export function isDiscriminator0000Reserved(options: {isStaff: boolean; discriminator: string}): boolean {
	const {isStaff, discriminator} = options;
	if (RuntimeConfig.tagStyle !== TagStyles.RANDOM) return false;
	return !isStaff && discriminator === '0000';
}
