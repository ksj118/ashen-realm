/**
 * ASHEN REALM 3단계 서버 진입점.
 *  - 정적 클라이언트(apps/web/dist)와 API 를 같은 오리진에서 서빙
 *  - DB: DB_DRIVER=sqlite(기본, node:sqlite WAL) | postgres(pg Pool)
 */
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { openDb } from './db';
import { registerRoutes } from './routes';
import { LivingWorld } from './living_world';

declare const __dirname: string | undefined;
const here = typeof __dirname === 'string' && __dirname ? __dirname : process.cwd();

/**
 * CORS 허용 오리진 — 기본값은 GitHub Pages 프론트엔드 + 로컬 개발 서버.
 *  - CORS_ORIGINS 환경변수(쉼표 구분)로 추가/변경할 수 있고 `*` 는 전체 허용.
 *  - localhost·127.0.0.1 은 포트와 무관하게 허용한다(Vite dev 5173, preview 4173 등).
 */
function isOriginAllowed(origin: string | undefined, extra: string[]): boolean {
  if (!origin) return true; // curl·서버 간 요청·same-origin
  if (extra.includes('*') || extra.includes(origin)) return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function corsOriginsFromEnv(): string[] {
  const raw = process.env.CORS_ORIGINS ?? 'https://ksj118.github.io';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

async function main(): Promise<void> {
  const log = (m: string): void => console.log(m);
  const dbPath = process.env.ASHEN_DB ?? resolve(here, '../data/ashen.db');
  const db = await openDb({ driver: process.env.DB_DRIVER ?? 'sqlite', file: dbPath, log });

  const app = Fastify({ logger: false, bodyLimit: 256 * 1024, trustProxy: true });
  const corsOrigins = corsOriginsFromEnv();
  await app.register(cors, {
    origin: (origin, cb) => cb(null, isOriginAllowed(origin, corsOrigins)),
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'authorization'],
    maxAge: 600,
  });

  app.setErrorHandler((err: Error, _req, reply) => {
    console.error('[ashen] request error:', err.message);
    reply.code(500).send({ ok: false, error: 'INTERNAL', message: err.message });
  });

  // 6단계 — 살아 있는 서버: 가상 모험가 시드 후 1초 루프 시작(50ms 전투 루프와 분리).
  const live = new LivingWorld(db);
  await live.seed();
  live.start();

  registerRoutes(app, db, live);

  const dist = resolve(here, '../../web/dist');
  if (existsSync(dist)) {
    await app.register(fastifyStatic, { root: dist, prefix: '/' });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ ok: false, error: 'NOT_FOUND' });
      return reply.sendFile('index.html');
    });
  }

  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
  await app.listen({ port, host });
  console.log(`[ashen] server on http://${host}:${port}  driver=${db.driver}  pid=${process.pid}`);

  const shutdown = async (): Promise<void> => {
    try {
      await app.close();
      await db.close();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
