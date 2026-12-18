/**
 * PostgreSQL 드라이버 (운영) — pg Pool + 커넥션 트랜잭션.
 *
 * - 호출부는 SQLite 와 같은 `?` 자리표시자를 쓴다. 이 어댑터가 `$1..$n` 으로 바꾼다.
 * - BIGINT(int8)는 pg 가 문자열로 주므로 Number 로 파싱한다(금액·시간은 2^53 미만).
 * - 동시 구매 같은 경합은 SQL 의 `WHERE status='active'` 조건부 UPDATE + rowCount 로 막는다
 *   (routes/economy 참조) — 그래서 READ COMMITTED 로 충분하다.
 *
 * 검증: 이 환경에는 PostgreSQL 서버 바이너리가 없어 pg-mem(테스트 전용)으로
 * 어댑터·마이그레이션·트랜잭션 경로를 실제로 돌린다(tests/pg_adapter.py).
 */
import type { Db, ExecResult, Row } from './index';

/** '?' 자리표시자를 $n 으로 (따옴표 안은 건드리지 않는다) */
export function toPgPlaceholders(sql: string): string {
  let out = '';
  let n = 0;
  let quote: string | null = null;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (quote) {
      out += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '?') {
      n += 1;
      out += `$${n}`;
      continue;
    }
    out += ch;
  }
  return out;
}

type Queryable = { query: (q: string, params?: unknown[]) => Promise<{ rows: Row[]; rowCount: number | null }> };

function wrap(q: Queryable, driver: 'postgres'): Db {
  const run = async (sql: string, args: unknown[]): Promise<ExecResult> => {
    const res = await q.query(toPgPlaceholders(sql), args);
    return { changes: res.rowCount ?? 0 };
  };
  const db: Db = {
    driver,
    async get<T = Row>(sql: string, ...args: unknown[]): Promise<T | undefined> {
      const res = await q.query(toPgPlaceholders(sql), args);
      return res.rows[0] as T | undefined;
    },
    async all<T = Row>(sql: string, ...args: unknown[]): Promise<T[]> {
      const res = await q.query(toPgPlaceholders(sql), args);
      return res.rows as T[];
    },
    run: (sql: string, ...args: unknown[]) => run(sql, args),
    async tx<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      return fn(db);
    },
    async close(): Promise<void> {
      /* 풀이 닫는다 */
    },
  };
  return db;
}

export async function openPostgres(url: string, log?: (m: string) => void): Promise<Db> {
  // 테스트는 pg-mem 을 ASHEN_PG_MODULE 로 주입한다.
  const modPath = process.env.ASHEN_PG_MODULE;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mod: any = modPath ? await import(modPath) : await import('pg');
  const PoolCtor = mod.Pool ?? mod.default?.Pool;
  if (!PoolCtor) throw new Error('pg Pool not found');
  if (mod.types?.setTypeParser) {
    mod.types.setTypeParser(20, (v: string) => Number(v)); // int8
    mod.types.setTypeParser(1700, (v: string) => Number(v)); // numeric
  }
  // Neon·Render 등 관리형 PG 는 TLS 가 필요하다. 접속 URL 의 sslmode=require 를
  // pg-connection-string 이 해석하지만(pg 8.13 부터는 verify-full 로 승격), URL 에 없을 때를 대비해
  // PG_SSL 로도 지정한다. PG_SSL 을 지정하면 URL 의 sslmode·channel_binding 은 제거해
  // 명시한 ssl 설정이 connectionString 파싱값에 덮이지 않게 한다.
  //   PG_SSL=no-verify(권장, 자체 서명/풀체인 무관) | require | disable
  const sslMode = (process.env.PG_SSL ?? '').toLowerCase();
  let connUrl = url;
  let ssl: false | { rejectUnauthorized: boolean } | undefined;
  if (sslMode) {
    try {
      const u = new URL(url);
      u.searchParams.delete('sslmode');
      u.searchParams.delete('channel_binding');
      connUrl = u.toString();
    } catch {
      /* URL 파싱 불가 시 원본 그대로 */
    }
    ssl = sslMode === 'disable' ? false : { rejectUnauthorized: false };
  }
  const pool = new PoolCtor({
    connectionString: connUrl,
    ...(ssl !== undefined ? { ssl } : {}),
    max: Number(process.env.PG_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  if (pool.on) pool.on('error', (e: Error) => log?.(`[db] pg pool error: ${e.message}`));

  const root = wrap(pool as Queryable, 'postgres');
  const db: Db = {
    ...root,
    async tx<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      const bound = wrap(client as Queryable, 'postgres');
      try {
        await client.query('BEGIN');
        const out = await fn(bound);
        await client.query('COMMIT');
        return out;
      } catch (e) {
        try {
          await client.query('ROLLBACK');
        } catch {
          /* rollback 실패는 원래 오류를 가리지 않는다 */
        }
        throw e;
      } finally {
        client.release();
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
  return db;
}
