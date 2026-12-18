-- ASHEN REALM v3.2 — 《심연의 균열》 1~100단 기록 · 장비 거래소 메타 마이그레이션
-- 서버 기동 시 자동 적용(migrate 008_v3_gear_rift).
CREATE TABLE IF NOT EXISTS v3_rift_records (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    stage        INTEGER NOT NULL DEFAULT 1,
    cleared      INTEGER NOT NULL DEFAULT 0,
    duration_ms  BIGINT NOT NULL DEFAULT 0,
    clear_ms     BIGINT,
    kills        INTEGER NOT NULL DEFAULT 0,
    max_combo    INTEGER NOT NULL DEFAULT 0,
    avg_dps      INTEGER NOT NULL DEFAULT 0,
    total_damage BIGINT NOT NULL DEFAULT 0,
    manual       INTEGER NOT NULL DEFAULT 0,
    clamped      INTEGER NOT NULL DEFAULT 0,
    score        BIGINT NOT NULL DEFAULT 0,
    gold         BIGINT NOT NULL DEFAULT 0,
    gear_json    TEXT NOT NULL DEFAULT '[]',
    created_at   BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_v3_rift_records_char ON v3_rift_records(character_id, stage, clear_ms);
CREATE INDEX IF NOT EXISTS ix_v3_rift_rank ON v3_rift_records(cleared, stage, clear_ms);

-- 거래소 장비 매물 스냅샷(JSON)
ALTER TABLE market_listings ADD COLUMN meta TEXT DEFAULT '{}';

-- v3.2 우편함(운영자 공지·선물) 테이블
CREATE TABLE IF NOT EXISTS v3_mail (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    title        TEXT NOT NULL,
    body         TEXT NOT NULL DEFAULT '',
    kind         TEXT NOT NULL DEFAULT 'gift',
    rewards_json TEXT NOT NULL DEFAULT '{}',
    claimed      INTEGER NOT NULL DEFAULT 0,
    created_at   BIGINT NOT NULL,
    claimed_at   BIGINT
);
CREATE INDEX IF NOT EXISTS ix_v3_mail_char ON v3_mail(character_id, claimed, created_at);
