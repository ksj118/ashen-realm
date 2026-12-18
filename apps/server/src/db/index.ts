/**
 * DB 추상화 — SQLite(개발·기본) / PostgreSQL(운영) 두 드라이버를 같은 인터페이스로 쓴다.
 *
 * 왜 async 인가: `pg` 는 비동기만 지원한다. 2단계의 동기 인터페이스를 유지하면
 * PG 경로를 흉내만 내게 되므로, 호출부를 전부 await 로 바꿨다(이 파일이 계약).
 *
 * DB_DRIVER=sqlite(기본) | postgres
 *   sqlite:   ASHEN_DB=/path/ashen.db
 *   postgres: DATABASE_URL=postgres://user:pass@host:5432/ashen
 */
export type Row = Record<string, unknown>;

export interface ExecResult {
  changes: number;
}

export interface Db {
  driver: 'sqlite' | 'postgres';
  get<T = Row>(sql: string, ...args: unknown[]): Promise<T | undefined>;
  all<T = Row>(sql: string, ...args: unknown[]): Promise<T[]>;
  run(sql: string, ...args: unknown[]): Promise<ExecResult>;
  /** 트랜잭션 — 콜백에 넘긴 tx 핸들로 실행해야 같은 연결에 묶인다. */
  tx<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface OpenOptions {
  driver?: string;
  file?: string;
  url?: string;
  log?: (msg: string) => void;
}

export async function openDb(opts: OpenOptions = {}): Promise<Db> {
  const driver = (opts.driver ?? process.env.DB_DRIVER ?? 'sqlite').toLowerCase();
  if (driver === 'postgres' || driver === 'pg') {
    const url = opts.url ?? process.env.DATABASE_URL ?? '';
    if (!url) throw new Error('DATABASE_URL is required when DB_DRIVER=postgres');
    const { openPostgres } = await import('./pg');
    const db = await openPostgres(url, opts.log);
    await migrate(db, opts.log);
    return db;
  }
  const file = opts.file ?? process.env.ASHEN_DB ?? 'data/ashen.db';
  const { openSqlite } = await import('./sqlite');
  const db = await openSqlite(file);
  await migrate(db, opts.log);
  return db;
}

// ---------------------------------------------------------------------------
// 마이그레이션 — 001 은 2단계 스키마, 002 는 3단계 추가분.
// 두 드라이버에 같은 문장을 쓸 수 있게 SQL 부분집합만 쓴다(시간·금액 BIGINT,
// 불리언은 INTEGER 0·1, JSON 은 TEXT). 차이는 migrate() 가 흡수한다.
// ---------------------------------------------------------------------------
const M001 = [
  `CREATE TABLE IF NOT EXISTS accounts (
    id            TEXT PRIMARY KEY,
    login         TEXT NOT NULL UNIQUE,
    pw_hash       TEXT NOT NULL,
    pw_salt       TEXT NOT NULL,
    name          TEXT NOT NULL,
    created_at    BIGINT NOT NULL,
    last_login_at BIGINT
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS ix_sessions_account ON sessions(account_id)`,
  `CREATE TABLE IF NOT EXISTS characters (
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
  )`,
  `CREATE TABLE IF NOT EXISTS gear (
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
  )`,
  `CREATE INDEX IF NOT EXISTS ix_gear_char ON gear(character_id, equipped)`,
  `CREATE TABLE IF NOT EXISTS materials (
    character_id TEXT NOT NULL,
    mat_id       TEXT NOT NULL,
    qty          BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (character_id, mat_id)
  )`,
  `CREATE TABLE IF NOT EXISTS gold_ledger (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    ts           BIGINT NOT NULL,
    kind         TEXT NOT NULL,
    gold_delta   BIGINT NOT NULL,
    detail       TEXT NOT NULL DEFAULT '{}'
  )`,
  `CREATE INDEX IF NOT EXISTS ix_ledger_char_ts ON gold_ledger(character_id, ts)`,
  `CREATE TABLE IF NOT EXISTS offline_claims (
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
  )`,
  `CREATE TABLE IF NOT EXISTS offline_cursors (
    character_id TEXT PRIMARY KEY,
    cursor_ms    BIGINT NOT NULL,
    updated_at   BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS boss_clears (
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
  )`,
  `CREATE TABLE IF NOT EXISTS market_listings (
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
  )`,
  `CREATE INDEX IF NOT EXISTS ix_listings_status ON market_listings(status, created_at)`,
  `CREATE TABLE IF NOT EXISTS market_trades (
    id         TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL,
    seller_id  TEXT NOT NULL,
    buyer_id   TEXT NOT NULL,
    tier       INTEGER NOT NULL,
    price      BIGINT NOT NULL,
    fee        BIGINT NOT NULL,
    ts         BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS ix_trades_tier_ts ON market_trades(tier, ts)`,
  `CREATE TABLE IF NOT EXISTS audit_log (
    id      TEXT PRIMARY KEY,
    ts      BIGINT NOT NULL,
    actor   TEXT NOT NULL,
    action  TEXT NOT NULL,
    detail  TEXT NOT NULL DEFAULT '{}'
  )`,
];

const M002 = [
  // 캐릭터: 지역·성형·활동·칭호·무기 스킨
  `ALTER TABLE characters ADD COLUMN region TEXT DEFAULT 'gate'`,
  `ALTER TABLE characters ADD COLUMN face TEXT DEFAULT 'a'`,
  `ALTER TABLE characters ADD COLUMN activity TEXT DEFAULT 'hunt'`,
  `ALTER TABLE characters ADD COLUMN title TEXT`,
  `ALTER TABLE characters ADD COLUMN skin TEXT DEFAULT 'default'`,
  // 장비: 종류(무기/방어구)·무기 타입·보너스 단계
  `ALTER TABLE gear ADD COLUMN kind TEXT DEFAULT 'gear'`,
  `ALTER TABLE gear ADD COLUMN wtype TEXT DEFAULT ''`,
  `ALTER TABLE gear ADD COLUMN bonus INTEGER DEFAULT 0`,
  // 생활 4종
  `CREATE TABLE IF NOT EXISTS skills (
    character_id TEXT NOT NULL,
    skill_id     TEXT NOT NULL,
    xp           BIGINT NOT NULL DEFAULT 0,
    gather_ms    BIGINT NOT NULL DEFAULT 0,
    units        BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (character_id, skill_id)
  )`,
  `CREATE TABLE IF NOT EXISTS owned_runes (
    character_id TEXT NOT NULL,
    rune_id      TEXT NOT NULL,
    created_at   BIGINT NOT NULL,
    PRIMARY KEY (character_id, rune_id)
  )`,
  `CREATE TABLE IF NOT EXISTS owned_cosmetics (
    character_id TEXT NOT NULL,
    cosmetic_id  TEXT NOT NULL,
    created_at   BIGINT NOT NULL,
    PRIMARY KEY (character_id, cosmetic_id)
  )`,
  `CREATE TABLE IF NOT EXISTS titles (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    title        TEXT NOT NULL,
    created_at   BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS ix_chars_level ON characters(level, xp)`,
  `CREATE INDEX IF NOT EXISTS ix_boss_best ON boss_clears(boss_id, duration_ms)`,
];

const M003 = [
  // Q·W·E 메인 스킬 젬 장착 상태(JSON: {q,w,e}) — R 은 전문화 고유 궁극기로 고정
  `ALTER TABLE characters ADD COLUMN active_gems TEXT DEFAULT ''`,
  // 보유 보조 젬(스타터 + 구매)
  `CREATE TABLE IF NOT EXISTS owned_gems (
    character_id TEXT NOT NULL,
    gem_id       TEXT NOT NULL,
    created_at   BIGINT NOT NULL,
    PRIMARY KEY (character_id, gem_id)
  )`,
  // 스킬별 보조 젬 2칸(Q/W/E/R × 2 = 8칸)
  `CREATE TABLE IF NOT EXISTS skill_gems (
    character_id TEXT NOT NULL,
    skill_key    TEXT NOT NULL,
    slot         INTEGER NOT NULL,
    gem_id       TEXT NOT NULL,
    PRIMARY KEY (character_id, skill_key, slot)
  )`,
];

const M004 = [
  // 4단계 — 장비 강화 단계(+0~+15)와 강화 시도 기록
  `ALTER TABLE gear ADD COLUMN enhance INTEGER DEFAULT 0`,
  // 4단계 — 생활 숙련도 승급 단계(0~5). 자동·오프라인 채집 효율이 영구히 오른다.
  `ALTER TABLE skills ADD COLUMN grade INTEGER DEFAULT 0`,
  // 아케이드 손컨 세션(채광·낚시·승급 시험) — 1회 수령·만료·점수 상한 검증의 기준
  `CREATE TABLE IF NOT EXISTS arcade_sessions (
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
  )`,
  `CREATE INDEX IF NOT EXISTS ix_arcade_char ON arcade_sessions(character_id, kind, started_at)`,
  // 대어 낚시 크기 기록(랭킹 기준)
  `CREATE TABLE IF NOT EXISTS fish_catches (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    fish_id      TEXT NOT NULL,
    size_cm      INTEGER NOT NULL,
    session_id   TEXT NOT NULL,
    created_at   BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS ix_fish_size ON fish_catches(fish_id, size_cm DESC)`,
  `CREATE INDEX IF NOT EXISTS ix_fish_char ON fish_catches(character_id, created_at)`,
  // 오버기어드 — 착용 부위 슬롯 영구 강화(장비를 갈아도 유지)
  `CREATE TABLE IF NOT EXISTS gear_slots (
    character_id TEXT NOT NULL,
    slot         TEXT NOT NULL,
    level        INTEGER NOT NULL DEFAULT 0,
    updated_at   BIGINT NOT NULL,
    PRIMARY KEY (character_id, slot)
  )`,
  // 강화 시도 원장(감사·연출 로그)
  `CREATE TABLE IF NOT EXISTS enhance_log (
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
  )`,
  `CREATE INDEX IF NOT EXISTS ix_enhance_char ON enhance_log(character_id, ts)`,
];

const M005 = [
  // 6단계 — 살아 있는 서버: 가상 모험가 표식·성격·연출 설정
  `ALTER TABLE characters ADD COLUMN is_bot INTEGER DEFAULT 0`,
  `ALTER TABLE characters ADD COLUMN personality TEXT DEFAULT '냉정'`,
  `ALTER TABLE characters ADD COLUMN social_json TEXT DEFAULT '{}'`,
  // 길드 — 봇 길드 2개는 시드, 유저도 창설 가능
  `CREATE TABLE IF NOT EXISTS guilds (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE,
    intro      TEXT NOT NULL DEFAULT '',
    notice     TEXT NOT NULL DEFAULT '',
    leader_id  TEXT NOT NULL DEFAULT '',
    is_bot     INTEGER NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS guild_members (
    character_id TEXT PRIMARY KEY,
    guild_id     TEXT NOT NULL,
    role         TEXT NOT NULL DEFAULT 'member',
    joined_at    BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS ix_guild_members_guild ON guild_members(guild_id)`,
  // 채팅 — 채널(all/guild/trade/system)·봇 여부·확성기(announce) 분리
  `CREATE TABLE IF NOT EXISTS chat_messages (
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
  )`,
  `CREATE INDEX IF NOT EXISTS ix_chat_channel_ts ON chat_messages(channel, ts)`,
  `CREATE INDEX IF NOT EXISTS ix_chat_guild_ts ON chat_messages(guild_id, ts)`,
  // 커뮤니티 게시판 — 글·댓글·추천
  `CREATE TABLE IF NOT EXISTS board_posts (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL DEFAULT '',
    author       TEXT NOT NULL,
    category     TEXT NOT NULL,
    title        TEXT NOT NULL,
    body         TEXT NOT NULL,
    likes        INTEGER NOT NULL DEFAULT 0,
    is_bot       INTEGER NOT NULL DEFAULT 0,
    created_at   BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS ix_board_category ON board_posts(category, created_at)`,
  `CREATE TABLE IF NOT EXISTS board_comments (
    id           TEXT PRIMARY KEY,
    post_id      TEXT NOT NULL,
    character_id TEXT NOT NULL DEFAULT '',
    author       TEXT NOT NULL,
    body         TEXT NOT NULL,
    is_bot       INTEGER NOT NULL DEFAULT 0,
    created_at   BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS ix_board_comments_post ON board_comments(post_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS board_likes (
    post_id      TEXT NOT NULL,
    character_id TEXT NOT NULL,
    created_at   BIGINT NOT NULL,
    PRIMARY KEY (post_id, character_id)
  )`,
  // 거래소 — 재료 매물(수량) 지원
  `ALTER TABLE market_listings ADD COLUMN item_kind TEXT DEFAULT 'gear'`,
  `ALTER TABLE market_listings ADD COLUMN qty INTEGER DEFAULT 1`,
];

// v3 전면 개편 — 캐릭터 상태(JSON) · 보스 기록 · 슬롯 강화 기록
const M006 = [
  `CREATE TABLE IF NOT EXISTS v3_state (
    character_id TEXT PRIMARY KEY,
    state_json   TEXT NOT NULL DEFAULT '{}',
    updated_at   BIGINT NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS v3_boss_log (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    boss_id      TEXT NOT NULL,
    win          INTEGER NOT NULL DEFAULT 0,
    duration_ms  BIGINT NOT NULL DEFAULT 0,
    hits_taken   INTEGER NOT NULL DEFAULT 0,
    breaks       INTEGER NOT NULL DEFAULT 0,
    created_at   BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS ix_v3_boss_log_char ON v3_boss_log(character_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS v3_enhance_log (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    kind         TEXT NOT NULL,
    from_level   INTEGER NOT NULL,
    to_level     INTEGER NOT NULL,
    result       TEXT NOT NULL,
    gold         BIGINT NOT NULL DEFAULT 0,
    essence      INTEGER NOT NULL DEFAULT 0,
    ts           BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS ix_v3_enhance_log_char ON v3_enhance_log(character_id, ts)`,
];

// v3.1 — 《심연의 폭주》 3분 도전 모드 기록
const M007 = [
  `CREATE TABLE IF NOT EXISTS v3_rush_records (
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
  )`,
  `CREATE INDEX IF NOT EXISTS ix_v3_rush_records_char ON v3_rush_records(character_id, score)`,
];

// v3.2 — 《심연의 균열》 1~100단 기록 · 장비 메타(거래소) · 보스 도전 비교
const M008 = [
  `CREATE TABLE IF NOT EXISTS v3_rift_records (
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
  )`,
  `CREATE INDEX IF NOT EXISTS ix_v3_rift_records_char ON v3_rift_records(character_id, stage, clear_ms)`,
  `CREATE INDEX IF NOT EXISTS ix_v3_rift_rank ON v3_rift_records(cleared, stage, clear_ms)`,
  `ALTER TABLE market_listings ADD COLUMN meta TEXT DEFAULT '{}'`,
  // v3.2 — 우편함(운영자 공지·선물)
  `CREATE TABLE IF NOT EXISTS v3_mail (
    id           TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    title        TEXT NOT NULL,
    body         TEXT NOT NULL DEFAULT '',
    kind         TEXT NOT NULL DEFAULT 'gift',
    rewards_json TEXT NOT NULL DEFAULT '{}',
    claimed      INTEGER NOT NULL DEFAULT 0,
    created_at   BIGINT NOT NULL,
    claimed_at   BIGINT
  )`,
  `CREATE INDEX IF NOT EXISTS ix_v3_mail_char ON v3_mail(character_id, claimed, created_at)`,
];

export const MIGRATIONS: { id: string; statements: string[] }[] = [
  { id: '001_core', statements: M001 },
  { id: '002_stage3', statements: M002 },
  { id: '003_skills_gems', statements: M003 },
  { id: '004_stage4_arcade_enhance', statements: M004 },
  { id: '005_social_guild_board', statements: M005 },
  { id: '006_v3_rework', statements: M006 },
  { id: '007_v3_rush', statements: M007 },
  { id: '008_v3_gear_rift', statements: M008 },
];

/** PostgreSQL 배포용 DDL(001~007) — deploy/migrations/001_init.sql 과 같은 내용 */
export function postgresDdl(): string {
  return [...M001, ...M002, ...M003, ...M004, ...M005, ...M006, ...M007, ...M008].map((s) => `${s.trim()};`).join('\n\n');
}

/** 005 단독 배포본 — deploy/migrations/005_social_guild_board.sql */
export function socialDdl(): string {
  return M005.map((s) => `${s.trim()};`).join('\n\n');
}

export async function migrate(db: Db, log?: (m: string) => void): Promise<void> {
  await db.run('CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at BIGINT NOT NULL)');
  const applied = new Set((await db.all<{ id: string }>('SELECT id FROM schema_migrations')).map((r) => r.id));
  for (const m of MIGRATIONS) {
    if (applied.has(m.id)) continue;
    for (const stmt of m.statements) {
      try {
        await db.run(stmt);
      } catch (e) {
        const msg = String((e as Error).message).toLowerCase();
        // 재실행·부분 적용 대비: 이미 있는 컬럼/테이블은 넘어간다.
        if (msg.includes('duplicate column') || msg.includes('already exists')) continue;
        throw e;
      }
    }
    await db.run('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)', m.id, Date.now());
    log?.(`[db] migration ${m.id} applied`);
  }
}
