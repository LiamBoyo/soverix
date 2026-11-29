// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	COMMENT_MAX_LENGTH_CEILING,
	MEDIA_PER_POST_CEILING,
	POST_MAX_LENGTH_CEILING,
	type RateLimitRule,
	type SocialConfig,
} from '../Config.ts';
import type {Database, Queryable} from '../db/Database.ts';
import {Errors} from '../Errors.ts';
import type {RateLimitAction} from '../RateLimiter.ts';

type Limits = {-readonly [K in keyof SocialConfig['limits']]: SocialConfig['limits'][K]};
type Rules = Record<RateLimitAction, RateLimitRule>;

interface SettingDefinition {
	readonly key: string;
	readonly min: number;
	readonly max: number;
	read(limits: Limits, rules: Rules): number;
	write(limits: Limits, rules: Rules, value: number): void;
}

const limit = (key: string, field: keyof Limits, min: number, max: number): SettingDefinition => ({
	key,
	min,
	max,
	read: (limits) => limits[field],
	write: (limits, _rules, value) => {
		limits[field] = value;
	},
});

const rate = (key: string, action: RateLimitAction): SettingDefinition => ({
	key,
	min: 1,
	max: 10_000,
	read: (_limits, rules) => rules[action].limit,
	write: (_limits, rules, value) => {
		rules[action] = {...rules[action], limit: value};
	},
});

/** The limits the admin page may change at runtime. The env value is the default; the ceilings stay. */
export const SETTINGS: ReadonlyArray<SettingDefinition> = [
	limit('post_max_length', 'postMaxLength', 1, POST_MAX_LENGTH_CEILING),
	limit('comment_max_length', 'commentMaxLength', 1, COMMENT_MAX_LENGTH_CEILING),
	limit('max_media_per_post', 'maxMediaPerPost', 0, MEDIA_PER_POST_CEILING),
	limit('max_revisions_per_post', 'maxRevisionsPerPost', 1, 500),
	limit('poll_option_max_length', 'pollOptionMaxLength', 1, 200),
	rate('rate_posts_per_hour', 'post'),
	rate('rate_comments_per_10_minutes', 'comment'),
	rate('rate_likes_per_minute', 'like'),
	rate('rate_edits_per_hour', 'edit'),
	rate('rate_votes_per_hour', 'vote'),
	rate('rate_reports_per_hour', 'report'),
	rate('rate_moderation_per_hour', 'moderation'),
];

export interface SettingJson {
	readonly key: string;
	readonly value: number;
	/** The env value, used when the override is removed. */
	readonly default: number;
	readonly min: number;
	readonly max: number;
	readonly overridden: boolean;
	readonly updated_by: string | null;
	readonly updated_at: string | null;
}

/**
 * Runtime limits. The services read the same `limits` and rate-limit `rules` objects, so a change
 * applies to the next request; overrides are kept in social_settings and applied again at startup.
 */
export class SettingsService {
	private readonly defaults: Map<string, number>;
	private readonly limits: Limits;
	private readonly rules: Rules;

	/**
	 * `limits` and `rules` must be the very objects the services and the RateLimiter read
	 * (config.limits and config.rateLimits); they are changed in place.
	 */
	public constructor(
		private readonly db: Database,
		limits: SocialConfig['limits'],
		rules: SocialConfig['rateLimits'],
	) {
		this.limits = limits as Limits;
		this.rules = rules as Rules;
		this.defaults = new Map(SETTINGS.map((setting) => [setting.key, setting.read(limits, rules)]));
	}

	/** Applies the stored overrides; values outside the current bounds are ignored. */
	public async load(): Promise<void> {
		const rows = await this.db.query<{key: string; value: number}>('SELECT key, value FROM social_settings');
		for (const row of rows) {
			const setting = SETTINGS.find((entry) => entry.key === row.key);
			if (setting && row.value >= setting.min && row.value <= setting.max) {
				setting.write(this.limits, this.rules, row.value);
			}
		}
	}

	public async list(db: Queryable = this.db): Promise<Array<SettingJson>> {
		const rows = await db.query<{key: string; updated_by: string; updated_at: Date}>(
			'SELECT key, updated_by::text AS updated_by, updated_at FROM social_settings',
		);
		const stored = new Map(rows.map((row) => [row.key, row]));
		return SETTINGS.map((setting) => {
			const row = stored.get(setting.key);
			return {
				key: setting.key,
				value: setting.read(this.limits, this.rules),
				default: this.defaults.get(setting.key) ?? 0,
				min: setting.min,
				max: setting.max,
				overridden: row !== undefined,
				updated_by: row?.updated_by ?? null,
				updated_at: row?.updated_at.toISOString() ?? null,
			};
		});
	}

	/**
	 * Sets (number) or resets (null) settings. All are validated before any is written. Returns the
	 * changes as {key: [old, new]} for the audit log.
	 */
	public async update(
		db: Queryable,
		actorUserId: string,
		changes: Readonly<Record<string, number | null>>,
	): Promise<Record<string, [number, number]>> {
		const plan: Array<{setting: SettingDefinition; value: number; reset: boolean}> = [];
		for (const [key, value] of Object.entries(changes)) {
			const setting = SETTINGS.find((entry) => entry.key === key);
			if (setting === undefined) {
				throw Errors.validation(`Unknown setting: ${key}`, {field: key});
			}
			if (value === null) {
				plan.push({setting, value: this.defaults.get(key) ?? setting.read(this.limits, this.rules), reset: true});
				continue;
			}
			if (!Number.isInteger(value) || value < setting.min || value > setting.max) {
				throw Errors.validation(`${key} must be an integer between ${setting.min} and ${setting.max}`, {
					field: key,
					min: setting.min,
					max: setting.max,
				});
			}
			plan.push({setting, value, reset: false});
		}
		const applied: Record<string, [number, number]> = {};
		for (const {setting, value, reset} of plan) {
			if (reset) {
				await db.query('DELETE FROM social_settings WHERE key = $1', [setting.key]);
			} else {
				await db.query(
					`INSERT INTO social_settings (key, value, updated_by) VALUES ($1, $2, $3)
					 ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
					[setting.key, value, actorUserId],
				);
			}
			applied[setting.key] = [setting.read(this.limits, this.rules), value];
		}
		return applied;
	}

	/** Called after the transaction committed, so a rolled-back update never changes the live limits. */
	public apply(applied: Readonly<Record<string, [number, number]>>): void {
		for (const [key, [, value]] of Object.entries(applied)) {
			SETTINGS.find((entry) => entry.key === key)?.write(this.limits, this.rules, value);
		}
	}
}
