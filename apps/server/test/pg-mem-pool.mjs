/**
 * 테스트 전용 pg 모듈 — pg-mem 으로 만든 인메모리 PostgreSQL 호환 엔진의 Pool.
 *
 * 이 환경에는 PostgreSQL 서버 바이너리가 없어(클라이언트 psql 만 존재)
 * DB_DRIVER=postgres 경로를 실제로 돌려보기 위한 대체 모듈이다.
 * 서버는 ASHEN_PG_MODULE 로 이 파일을 주입받으면 `pg` 대신 이 Pool 을 쓴다.
 * 운영에서는 ASHEN_PG_MODULE 없이 실제 `pg` 를 쓴다(deploy/setup_vps.sh).
 */
import { newDb } from 'pg-mem';

const mem = newDb({ autoCreateForeignKeyIndices: true });
const pg = mem.adapters.createPg();

export const Pool = pg.Pool;
export const Client = pg.Client;
export default { Pool, Client };
