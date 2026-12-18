-- ASHEN REALM — v3 전면 개편(달토끼식 몹몰이 마검사) 마이그레이션
-- 서버 기동 시 자동 적용(migrate 006_v3_rework). 수동 적용: psql -d ashen -f deploy/migrations/006_v3_rework.sql
CREATE TABLE IF NOT EXISTS v3_state (
    character_id TEXT PRIMARY KEY,
    state_json   TEXT NOT NULL DEFAULT '{}',
    updated_at   BIGINT NOT NULL DEFAULT 0
  );

CREATE TABLE IF NOT EXISTS v3_boss_log (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    boss_id      TEXT NOT NULL,
    win          INTEGER NOT NULL DEFAULT 0,
    duration_ms  BIGINT NOT NULL DEFAULT 0,
    hits_taken   INTEGER NOT NULL DEFAULT 0,
    breaks       INTEGER NOT NULL DEFAULT 0,
    created_at   BIGINT NOT NULL
  );

CREATE INDEX IF NOT EXISTS ix_v3_boss_log_char ON v3_boss_log(character_id, created_at);

CREATE TABLE IF NOT EXISTS v3_enhance_log (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    kind         TEXT NOT NULL,
    from_level   INTEGER NOT NULL,
    to_level     INTEGER NOT NULL,
    result       TEXT NOT NULL,
    gold         BIGINT NOT NULL DEFAULT 0,
    essence      INTEGER NOT NULL DEFAULT 0,
    ts           BIGINT NOT NULL
  );

CREATE INDEX IF NOT EXISTS ix_v3_enhance_log_char ON v3_enhance_log(character_id, ts);
