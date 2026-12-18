-- ASHEN REALM — PostgreSQL 초기 스키마 (자동 생성: tools/gen_pg_sql.mjs)
-- 적용: psql -d ashen -f deploy/migrations/001_init.sql
-- 원칙: 시간·금액 BIGINT(ms/원, UTC), 불리언은 INTEGER 0·1, JSON 은 TEXT + 앱 검증.
-- 마이그레이션 이력은 schema_migrations 에 기록되며 서버가 기동 시 002 이후를 자동 적용한다.

CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at BIGINT NOT NULL);

CREATE TABLE IF NOT EXISTS accounts (
    id            TEXT PRIMARY KEY,
    login         TEXT NOT NULL UNIQUE,
    pw_hash       TEXT NOT NULL,
    pw_salt       TEXT NOT NULL,
    name          TEXT NOT NULL,
    created_at    BIGINT NOT NULL,
    last_login_at BIGINT
  );

CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL
  );

CREATE INDEX IF NOT EXISTS ix_sessions_account ON sessions(account_id);

CREATE TABLE IF NOT EXISTS characters (
    id         TEXT PRIMARY KEY,
    account_id TEXT NOT NULL UNIQUE,
    name       TEXT NOT NULL,
    gender     TEXT NOT NULL,
    hair       TEXT NOT NULL,
    outfit     TEXT NOT NULL,
    weapon     TEXT NOT NULL,
    spec_index INTEGER NOT NULL DEFAULT 0,
    runes      TEXT NOT NULL DEFAULT '[]',
    level      INTEGER NOT NULL DEFAULT 1,
    xp         BIGINT NOT NULL DEFAULT 0,
    gold       BIGINT NOT NULL DEFAULT 0,
    potions    INTEGER NOT NULL DEFAULT 3,
    kills      BIGINT NOT NULL DEFAULT 0,
    deaths     BIGINT NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  );

CREATE TABLE IF NOT EXISTS gear (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    tier         INTEGER NOT NULL,
    life_ms      BIGINT NOT NULL,
    life_max     BIGINT NOT NULL,
    wear_ms      BIGINT NOT NULL DEFAULT 0,
    repairs      INTEGER NOT NULL DEFAULT 0,
    crafter      TEXT NOT NULL,
    created_at   BIGINT NOT NULL,
    equipped     INTEGER NOT NULL DEFAULT 1,
    listed       INTEGER NOT NULL DEFAULT 0
  );

CREATE INDEX IF NOT EXISTS ix_gear_char ON gear(character_id, equipped);

CREATE TABLE IF NOT EXISTS materials (
    character_id TEXT NOT NULL,
    mat_id       TEXT NOT NULL,
    qty          BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (character_id, mat_id)
  );

CREATE TABLE IF NOT EXISTS gold_ledger (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    ts           BIGINT NOT NULL,
    kind         TEXT NOT NULL,
    gold_delta   BIGINT NOT NULL,
    detail       TEXT NOT NULL DEFAULT '{}'
  );

CREATE INDEX IF NOT EXISTS ix_ledger_char_ts ON gold_ledger(character_id, ts);

CREATE TABLE IF NOT EXISTS offline_claims (
    claim_id     TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    from_ms      BIGINT NOT NULL,
    to_ms        BIGINT NOT NULL,
    applied_ms   BIGINT NOT NULL,
    capped_ms    BIGINT NOT NULL,
    kills        BIGINT NOT NULL,
    gold         BIGINT NOT NULL,
    mats         TEXT NOT NULL DEFAULT '{}',
    state        TEXT NOT NULL DEFAULT '{}',
    created_at   BIGINT NOT NULL
  );

CREATE TABLE IF NOT EXISTS offline_cursors (
    character_id TEXT PRIMARY KEY,
    cursor_ms    BIGINT NOT NULL,
    updated_at   BIGINT NOT NULL
  );

CREATE TABLE IF NOT EXISTS boss_clears (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    fight_id     TEXT NOT NULL,
    boss_id      TEXT NOT NULL,
    hits_taken   INTEGER NOT NULL,
    dodges       INTEGER NOT NULL,
    duration_ms  BIGINT NOT NULL,
    gold         BIGINT NOT NULL,
    mats         TEXT NOT NULL DEFAULT '{}',
    created_at   BIGINT NOT NULL,
    UNIQUE (character_id, fight_id)
  );

CREATE TABLE IF NOT EXISTS market_listings (
    id           TEXT PRIMARY KEY,
    seller_id    TEXT NOT NULL,
    item_id      TEXT NOT NULL,
    item_name    TEXT NOT NULL,
    tier         INTEGER NOT NULL,
    price        BIGINT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'active',
    created_at   BIGINT NOT NULL,
    expires_at   BIGINT NOT NULL,
    buyer_id     TEXT,
    sold_at      BIGINT
  );

CREATE INDEX IF NOT EXISTS ix_listings_status ON market_listings(status, created_at);

CREATE TABLE IF NOT EXISTS market_trades (
    id         TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL,
    seller_id  TEXT NOT NULL,
    buyer_id   TEXT NOT NULL,
    tier       INTEGER NOT NULL,
    price      BIGINT NOT NULL,
    fee        BIGINT NOT NULL,
    ts         BIGINT NOT NULL
  );

CREATE INDEX IF NOT EXISTS ix_trades_tier_ts ON market_trades(tier, ts);

CREATE TABLE IF NOT EXISTS audit_log (
    id      TEXT PRIMARY KEY,
    ts      BIGINT NOT NULL,
    actor   TEXT NOT NULL,
    action  TEXT NOT NULL,
    detail  TEXT NOT NULL DEFAULT '{}'
  );

ALTER TABLE characters ADD COLUMN region TEXT DEFAULT 'gate';

ALTER TABLE characters ADD COLUMN face TEXT DEFAULT 'a';

ALTER TABLE characters ADD COLUMN activity TEXT DEFAULT 'hunt';

ALTER TABLE characters ADD COLUMN title TEXT;

ALTER TABLE characters ADD COLUMN skin TEXT DEFAULT 'default';

ALTER TABLE gear ADD COLUMN kind TEXT DEFAULT 'gear';

ALTER TABLE gear ADD COLUMN wtype TEXT DEFAULT '';

ALTER TABLE gear ADD COLUMN bonus INTEGER DEFAULT 0;

CREATE TABLE IF NOT EXISTS skills (
    character_id TEXT NOT NULL,
    skill_id     TEXT NOT NULL,
    xp           BIGINT NOT NULL DEFAULT 0,
    gather_ms    BIGINT NOT NULL DEFAULT 0,
    units        BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (character_id, skill_id)
  );

CREATE TABLE IF NOT EXISTS owned_runes (
    character_id TEXT NOT NULL,
    rune_id      TEXT NOT NULL,
    created_at   BIGINT NOT NULL,
    PRIMARY KEY (character_id, rune_id)
  );

CREATE TABLE IF NOT EXISTS owned_cosmetics (
    character_id TEXT NOT NULL,
    cosmetic_id  TEXT NOT NULL,
    created_at   BIGINT NOT NULL,
    PRIMARY KEY (character_id, cosmetic_id)
  );

CREATE TABLE IF NOT EXISTS titles (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    title        TEXT NOT NULL,
    created_at   BIGINT NOT NULL
  );

CREATE INDEX IF NOT EXISTS ix_chars_level ON characters(level, xp);

CREATE INDEX IF NOT EXISTS ix_boss_best ON boss_clears(boss_id, duration_ms);

ALTER TABLE characters ADD COLUMN active_gems TEXT DEFAULT '';

CREATE TABLE IF NOT EXISTS owned_gems (
    character_id TEXT NOT NULL,
    gem_id       TEXT NOT NULL,
    created_at   BIGINT NOT NULL,
    PRIMARY KEY (character_id, gem_id)
  );

CREATE TABLE IF NOT EXISTS skill_gems (
    character_id TEXT NOT NULL,
    skill_key    TEXT NOT NULL,
    slot         INTEGER NOT NULL,
    gem_id       TEXT NOT NULL,
    PRIMARY KEY (character_id, skill_key, slot)
  );

ALTER TABLE gear ADD COLUMN enhance INTEGER DEFAULT 0;

ALTER TABLE skills ADD COLUMN grade INTEGER DEFAULT 0;

CREATE TABLE IF NOT EXISTS arcade_sessions (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    kind         TEXT NOT NULL,
    skill        TEXT NOT NULL DEFAULT '',
    seed         BIGINT NOT NULL,
    plan         TEXT NOT NULL DEFAULT '{}',
    state        TEXT NOT NULL DEFAULT 'open',
    score        INTEGER NOT NULL DEFAULT 0,
    ratio_bp     INTEGER NOT NULL DEFAULT 0,
    result       TEXT NOT NULL DEFAULT '{}',
    started_at   BIGINT NOT NULL,
    expires_at   BIGINT NOT NULL,
    claimed_at   BIGINT
  );

CREATE INDEX IF NOT EXISTS ix_arcade_char ON arcade_sessions(character_id, kind, started_at);

CREATE TABLE IF NOT EXISTS fish_catches (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    fish_id      TEXT NOT NULL,
    size_cm      INTEGER NOT NULL,
    session_id   TEXT NOT NULL,
    created_at   BIGINT NOT NULL
  );

CREATE INDEX IF NOT EXISTS ix_fish_size ON fish_catches(fish_id, size_cm DESC);

CREATE INDEX IF NOT EXISTS ix_fish_char ON fish_catches(character_id, created_at);

CREATE TABLE IF NOT EXISTS gear_slots (
    character_id TEXT NOT NULL,
    slot         TEXT NOT NULL,
    level        INTEGER NOT NULL DEFAULT 0,
    updated_at   BIGINT NOT NULL,
    PRIMARY KEY (character_id, slot)
  );

CREATE TABLE IF NOT EXISTS enhance_log (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    gear_id      TEXT NOT NULL,
    from_level   INTEGER NOT NULL,
    to_level     INTEGER NOT NULL,
    result       TEXT NOT NULL,
    gold         BIGINT NOT NULL,
    shard        INTEGER NOT NULL,
    fabranium    INTEGER NOT NULL,
    refund_shard INTEGER NOT NULL DEFAULT 0,
    refund_fab   INTEGER NOT NULL DEFAULT 0,
    ts           BIGINT NOT NULL
  );

CREATE INDEX IF NOT EXISTS ix_enhance_char ON enhance_log(character_id, ts);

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
