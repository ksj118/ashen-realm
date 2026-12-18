-- ASHEN REALM — 6단계 소셜(길드·채팅·게시판·거래소 재료 매물) 마이그레이션 (자동 생성: tools/gen_pg_sql.mjs)
-- 적용: psql -d ashen -f deploy/migrations/005_social_guild_board.sql
ALTER TABLE characters ADD COLUMN is_bot INTEGER DEFAULT 0;

ALTER TABLE characters ADD COLUMN personality TEXT DEFAULT '냉정';

ALTER TABLE characters ADD COLUMN social_json TEXT DEFAULT '{}';

CREATE TABLE IF NOT EXISTS guilds (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE,
    intro      TEXT NOT NULL DEFAULT '',
    notice     TEXT NOT NULL DEFAULT '',
    leader_id  TEXT NOT NULL DEFAULT '',
    is_bot     INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL
  );

CREATE TABLE IF NOT EXISTS guild_members (
    character_id TEXT PRIMARY KEY,
    guild_id     TEXT NOT NULL,
    role         TEXT NOT NULL DEFAULT 'member',
    joined_at    BIGINT NOT NULL
  );

CREATE INDEX IF NOT EXISTS ix_guild_members_guild ON guild_members(guild_id);

CREATE TABLE IF NOT EXISTS chat_messages (
    id           TEXT PRIMARY KEY,
    channel      TEXT NOT NULL,
    guild_id     TEXT NOT NULL DEFAULT '',
    character_id TEXT NOT NULL DEFAULT '',
    author       TEXT NOT NULL,
    text         TEXT NOT NULL,
    tone         TEXT NOT NULL DEFAULT '',
    ts           BIGINT NOT NULL,
    is_bot       INTEGER NOT NULL DEFAULT 0,
    announce     INTEGER NOT NULL DEFAULT 0
  );

CREATE INDEX IF NOT EXISTS ix_chat_channel_ts ON chat_messages(channel, ts);

CREATE INDEX IF NOT EXISTS ix_chat_guild_ts ON chat_messages(guild_id, ts);

CREATE TABLE IF NOT EXISTS board_posts (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL DEFAULT '',
    author       TEXT NOT NULL,
    category     TEXT NOT NULL,
    title        TEXT NOT NULL,
    body         TEXT NOT NULL,
    likes        INTEGER NOT NULL DEFAULT 0,
    is_bot       INTEGER NOT NULL DEFAULT 0,
    created_at   BIGINT NOT NULL
  );

CREATE INDEX IF NOT EXISTS ix_board_category ON board_posts(category, created_at);

CREATE TABLE IF NOT EXISTS board_comments (
    id           TEXT PRIMARY KEY,
    post_id      TEXT NOT NULL,
    character_id TEXT NOT NULL DEFAULT '',
    author       TEXT NOT NULL,
    body         TEXT NOT NULL,
    is_bot       INTEGER NOT NULL DEFAULT 0,
    created_at   BIGINT NOT NULL
  );

CREATE INDEX IF NOT EXISTS ix_board_comments_post ON board_comments(post_id, created_at);

CREATE TABLE IF NOT EXISTS board_likes (
    post_id      TEXT NOT NULL,
    character_id TEXT NOT NULL,
    created_at   BIGINT NOT NULL,
    PRIMARY KEY (post_id, character_id)
  );

ALTER TABLE market_listings ADD COLUMN item_kind TEXT DEFAULT 'gear';

ALTER TABLE market_listings ADD COLUMN qty INTEGER DEFAULT 1;
