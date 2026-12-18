// SPDX-License-Identifier: AGPL-3.0-or-later

import type {UserID} from '@app/api/BrandedTypes';
import {deleteOneOrMany, fetchOne, upsertOne} from '@app/api/database/CassandraQueryExecution';
import {
	SoverixTypingStyleConfig,
	type SoverixTypingStyleConfigRow,
	type SoverixTypingStyleRow,
	SoverixTypingStyles,
} from '@app/api/soverix_typing_style/SoverixTypingStyleTables';

const FETCH_STYLE = SoverixTypingStyles.select({where: SoverixTypingStyles.where.eq('user_id'), limit: 1});
const FETCH_CONFIG = SoverixTypingStyleConfig.select({where: SoverixTypingStyleConfig.where.eq('key'), limit: 1});

const ENABLED_KEY = 'enabled';

export class SoverixTypingStyleRepository {
	async getRow(userId: UserID): Promise<SoverixTypingStyleRow | null> {
		return await fetchOne<SoverixTypingStyleRow>(FETCH_STYLE.bind({user_id: userId}));
	}

	async upsertRow(row: SoverixTypingStyleRow): Promise<void> {
		await upsertOne(SoverixTypingStyles.upsertAll(row));
	}

	async deleteRow(userId: UserID): Promise<void> {
		await deleteOneOrMany(SoverixTypingStyles.deleteByPk({user_id: userId}));
	}

	async isEnabled(): Promise<boolean> {
		return (await fetchOne<SoverixTypingStyleConfigRow>(FETCH_CONFIG.bind({key: ENABLED_KEY})))?.value === 'true';
	}

	async setEnabled(enabled: boolean): Promise<void> {
		await upsertOne(SoverixTypingStyleConfig.upsertAll({key: ENABLED_KEY, value: String(enabled)}));
	}
}

export const soverixTypingStyleRepository = new SoverixTypingStyleRepository();
