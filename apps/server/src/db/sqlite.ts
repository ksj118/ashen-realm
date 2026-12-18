/**
 * SQLite 드라이버 (개발·테스트 기본) — Node 내장 node:sqlite, WAL.
 * 인터페이스는 async 지만 내부는 동기 호출이라 오버헤드가 없다.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Db, ExecResult, Row } from './index';

export async function openSqlite(file: string): Promise<Db> {
  if (file !== ':memory:') mkdirSync(dirname(resolve(file)), { recursive: true });
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL');
  raw.exec('PRAGMA foreign_keys = ON');
  raw.exec('PRAGMA synchronous = NORMAL');
  raw.exec('PRAGMA busy_timeout = 5000');

  let inTx = false;

  const db: Db = {
    driver: 'sqlite',
    async get<T = Row>(sql: string, ...args: unknown[]): Promise<T | undefined> {
      return raw.prepare(sql).get(...(args as never[])) as T | undefined;
    },
    async all<T = Row>(sql: string, ...args: unknown[]): Promise<T[]> {
      return raw.prepare(sql).all(...(args as never[])) as T[];
    },
    async run(sql: string, ...args: unknown[]): Promise<ExecResult> {
      const r = raw.prepare(sql).run(...(args as never[]));
      return { changes: Number(r.changes) };
    },
    async tx<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      if (inTx) return fn(db); // 중첩 호출은 같은 트랜잭션에 합류
      raw.exec('BEGIN IMMEDIATE');
      inTx = true;
      try {
        const out = await fn(db);
        raw.exec('COMMIT');
        return out;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      } finally {
        inTx = false;
      }
    },
    async close(): Promise<void> {
      raw.close();
    },
  };
  return db;
}
