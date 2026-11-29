// SPDX-License-Identifier: AGPL-3.0-or-later

import type {Database} from './Database.ts';

interface Migration {
	readonly id: number;
	readonly name: string;
	readonly sql: string;
}

/**
 * Append-only. Never edit a migration that has shipped; add a new one instead.
 * The schema follows SOVERIX-SOCIAL-SPEC.md. Columns for later phases exist already
 * (nullable or with defaults) so phases 2-3 do not need table rewrites.
 */
export const MIGRATIONS: ReadonlyArray<Migration> = [
	{
		id: 1,
		name: 'phase1_core',
		sql: `
CREATE TABLE posts (
	id bigint PRIMARY KEY,
	author_user_id bigint NOT NULL,
	community_id bigint NULL,
	visibility text NOT NULL CHECK (visibility IN ('friends', 'selected', 'public', 'community', 'community_friends')),
	body text NOT NULL DEFAULT '',
	quoted_post_id bigint NULL REFERENCES posts (id),
	comment_policy text NOT NULL DEFAULT 'everyone' CHECK (comment_policy IN ('everyone', 'friends', 'nobody')),
	poll_id bigint NULL,
	link_preview jsonb NULL,
	like_count integer NOT NULL DEFAULT 0 CHECK (like_count >= 0),
	comment_count integer NOT NULL DEFAULT 0 CHECK (comment_count >= 0),
	edited_at timestamptz NULL,
	deleted_at timestamptz NULL,
	deleted_by bigint NULL,
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX posts_author_id_idx ON posts (author_user_id, id DESC) WHERE deleted_at IS NULL;

CREATE TABLE post_media (
	id bigint PRIMARY KEY,
	post_id bigint NULL REFERENCES posts (id),
	uploader_user_id bigint NOT NULL,
	type text NOT NULL CHECK (type IN ('image', 'gif')),
	storage_key text NOT NULL UNIQUE,
	mime text NOT NULL,
	width integer NOT NULL,
	height integer NOT NULL,
	size integer NOT NULL,
	sort integer NOT NULL DEFAULT 0,
	deleted_at timestamptz NULL,
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX post_media_post_idx ON post_media (post_id, sort) WHERE post_id IS NOT NULL;
CREATE INDEX post_media_orphan_idx ON post_media (created_at) WHERE post_id IS NULL AND deleted_at IS NULL;

CREATE TABLE post_likes (
	post_id bigint NOT NULL REFERENCES posts (id),
	user_id bigint NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (post_id, user_id)
);

CREATE TABLE comments (
	id bigint PRIMARY KEY,
	post_id bigint NOT NULL REFERENCES posts (id),
	parent_comment_id bigint NULL REFERENCES comments (id),
	author_user_id bigint NOT NULL,
	body text NOT NULL,
	deleted_at timestamptz NULL,
	deleted_by bigint NULL,
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX comments_post_top_idx ON comments (post_id, id) WHERE parent_comment_id IS NULL;
CREATE INDEX comments_parent_idx ON comments (parent_comment_id, id) WHERE parent_comment_id IS NOT NULL;

-- Snapshot of each user's own Fluxer blocks, refreshed whenever the service fetches
-- that user's relationships. Fluxer only exposes your own blocks, so the reverse
-- direction is only known once the other user has used Social.
CREATE TABLE user_blocks (
	blocker_user_id bigint NOT NULL,
	blocked_user_id bigint NOT NULL,
	synced_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (blocker_user_id, blocked_user_id)
);
CREATE INDEX user_blocks_blocked_idx ON user_blocks (blocked_user_id);
`,
	},
	{
		id: 2,
		name: 'phase2_post_revisions',
		sql: `
-- Earlier versions of edited posts (SOVERIX-SOCIAL-SPEC.md, "Szerkesztés"). One row per replaced
-- version: revision 1 is the original, the current version lives in posts and is number count + 1.
CREATE TABLE post_revisions (
	post_id bigint NOT NULL REFERENCES posts (id),
	revision integer NOT NULL CHECK (revision >= 1),
	body text NOT NULL,
	-- [{id, type, mime, width, height}] in display order, as the version showed them.
	media_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(media_snapshot) = 'array'),
	-- When this version was published (the post's created_at, or the edit that produced it).
	written_at timestamptz NOT NULL,
	-- When an edit replaced it.
	edited_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (post_id, revision)
);

-- An image removed by an edit stays attached to the post (and in storage) for the history; it is only
-- hidden from the current version. Deleting the post marks it deleted like the others.
ALTER TABLE post_media ADD COLUMN detached_at timestamptz NULL;
`,
	},
	{
		id: 3,
		name: 'phase2_polls',
		sql: `
-- Polls (SOVERIX-SOCIAL-SPEC.md, "Szavazás"). The question is the post's text; posts.poll_id points here.
CREATE TABLE polls (
	id bigint PRIMARY KEY,
	multiple_choice boolean NOT NULL DEFAULT false,
	show_voters boolean NOT NULL DEFAULT false,
	-- Planned end chosen by the author; NULL means no deadline.
	ends_at timestamptz NULL,
	-- Set when the author closes the poll early.
	closed_at timestamptz NULL,
	created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE poll_options (
	id bigint PRIMARY KEY,
	poll_id bigint NOT NULL REFERENCES polls (id),
	label text NOT NULL,
	sort integer NOT NULL CHECK (sort >= 0),
	UNIQUE (poll_id, sort)
);

CREATE TABLE poll_votes (
	poll_id bigint NOT NULL REFERENCES polls (id),
	option_id bigint NOT NULL REFERENCES poll_options (id),
	user_id bigint NOT NULL,
	created_at timestamptz NOT NULL DEFAULT now(),
	PRIMARY KEY (option_id, user_id)
);
CREATE INDEX poll_votes_poll_user_idx ON poll_votes (poll_id, user_id);

-- posts.poll_id exists since migration 1 (NULL everywhere until now).
ALTER TABLE posts ADD CONSTRAINT posts_poll_id_fkey FOREIGN KEY (poll_id) REFERENCES polls (id);
CREATE UNIQUE INDEX posts_poll_id_idx ON posts (poll_id) WHERE poll_id IS NOT NULL;

-- [{id, label}] in display order when the replaced version had a poll.
ALTER TABLE post_revisions ADD COLUMN poll_snapshot jsonb NULL
	CHECK (poll_snapshot IS NULL OR jsonb_typeof(poll_snapshot) = 'array');
`,
	},
	{
		id: 4,
		name: 'phase3_moderation',
		sql: `
-- Per-user Social rights set by Social admins: posting to Everyone, and posting bans.
-- Banned while banned_at is set and banned_until is NULL (permanent) or in the future.
CREATE TABLE user_permissions (
	user_id bigint PRIMARY KEY,
	can_post_public boolean NOT NULL DEFAULT false,
	banned_at timestamptz NULL,
	banned_until timestamptz NULL,
	ban_reason text NULL,
	updated_by bigint NOT NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_preferences (
	user_id bigint PRIMARY KEY,
	default_feed text NOT NULL DEFAULT 'everyone' CHECK (default_feed IN ('everyone', 'friends')),
	updated_at timestamptz NOT NULL DEFAULT now()
);

-- Limits changed at runtime from the admin page; a missing key means the env value.
CREATE TABLE social_settings (
	key text PRIMARY KEY,
	value integer NOT NULL,
	updated_by bigint NOT NULL,
	updated_at timestamptz NOT NULL DEFAULT now()
);

-- Audit log of admin actions.
CREATE TABLE mod_actions (
	id bigint PRIMARY KEY,
	actor_user_id bigint NOT NULL,
	action text NOT NULL,
	target_type text NOT NULL,
	target_id bigint NULL,
	reason text NULL,
	details jsonb NULL,
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mod_actions_id_idx ON mod_actions (id DESC);

-- Reports (SOVERIX-SOCIAL-SPEC.md, "Jelentés").
CREATE TABLE reports (
	id bigint PRIMARY KEY,
	target_type text NOT NULL CHECK (target_type IN ('post', 'comment')),
	target_id bigint NOT NULL,
	post_id bigint NOT NULL REFERENCES posts (id),
	target_author_id bigint NOT NULL,
	reporter_id bigint NOT NULL,
	reason text NOT NULL CHECK (reason IN ('nsfw', 'spam', 'harassment', 'other')),
	note text NULL,
	status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
	handled_by bigint NULL,
	handled_at timestamptz NULL,
	resolution text NULL,
	created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX reports_open_once_idx ON reports (target_type, target_id, reporter_id) WHERE status = 'open';
CREATE INDEX reports_status_idx ON reports (status, id DESC);

-- The Everyone feed.
CREATE INDEX posts_public_idx ON posts (id DESC) WHERE visibility = 'public' AND deleted_at IS NULL;
`,
	},
	{
		id: 5,
		name: 'phase3_security',
		sql: `
-- Users the Fluxer API reported as staff when they last used Social. Only owners
-- (SOCIAL_ADMIN_USER_IDS) may ban or unban them. A staff user who never used Social is unknown here.
CREATE TABLE known_staff (
	user_id bigint PRIMARY KEY,
	checked_at timestamptz NOT NULL DEFAULT now()
);

-- The moderation log is append-only: the service never changes it, and the database refuses it too.
CREATE FUNCTION mod_actions_append_only() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
	RAISE EXCEPTION 'mod_actions is append-only (% refused)', TG_OP USING ERRCODE = 'insufficient_privilege';
END
$fn$;
CREATE TRIGGER mod_actions_no_change BEFORE UPDATE OR DELETE ON mod_actions
	FOR EACH ROW EXECUTE FUNCTION mod_actions_append_only();
CREATE TRIGGER mod_actions_no_truncate BEFORE TRUNCATE ON mod_actions
	FOR EACH STATEMENT EXECUTE FUNCTION mod_actions_append_only();
`,
	},
];

export async function runMigrations(db: Database): Promise<Array<number>> {
	await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
		id integer PRIMARY KEY,
		name text NOT NULL,
		applied_at timestamptz NOT NULL DEFAULT now()
	)`);
	const applied: Array<number> = [];
	for (const migration of MIGRATIONS) {
		const didApply = await db.transaction(async (tx) => {
			// Serialise concurrent starters; the lock is released at commit.
			await tx.query('SELECT pg_advisory_xact_lock(7314001)');
			const existing = await tx.query('SELECT 1 FROM schema_migrations WHERE id = $1', [migration.id]);
			if (existing.length > 0) {
				return false;
			}
			await tx.exec(migration.sql);
			await tx.query('INSERT INTO schema_migrations (id, name) VALUES ($1, $2)', [migration.id, migration.name]);
			return true;
		});
		if (didApply) {
			applied.push(migration.id);
		}
	}
	return applied;
}
