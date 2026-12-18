-- ASHEN REALM — v3.1 《심연의 폭주》 3분 도전 모드 기록 마이그레이션
-- 서버 기동 시 자동 적용(migrate 007_v3_rush).
CREATE TABLE IF NOT EXISTS v3_rush_records (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    duration_ms  BIGINT NOT NULL DEFAULT 0,
    kills        INTEGER NOT NULL DEFAULT 0,
    max_combo    INTEGER NOT NULL DEFAULT 0,
    avg_dps      INTEGER NOT NULL DEFAULT 0,
    boss_killed  INTEGER NOT NULL DEFAULT 0,
    manual       INTEGER NOT NULL DEFAULT 0,
    score        BIGINT NOT NULL DEFAULT 0,
    gold         BIGINT NOT NULL DEFAULT 0,
    clamped      INTEGER NOT NULL DEFAULT 0,
    created_at   BIGINT NOT NULL
  );

CREATE INDEX IF NOT EXISTS ix_v3_rush_records_char ON v3_rush_records(character_id, score);
