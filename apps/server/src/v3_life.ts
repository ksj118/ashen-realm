/**
 * ASHEN REALM v3 — 생활 2종(낚시·밀렵) 서버 권위 아케이드 세션.
 *  - 낚시: 제압 바(기존 simulateFishing) — 제압률 100%일 때만 포획.
 *  - 밀렵: 약점 클릭(osu! 식 scoreMining) — 사냥감을 정확히 찌르면 사냥고기 획득.
 *  - 보상: 물고기/사냥고기(+극악 확률 스킨조각·스킬잼·보조잼·심연 정수).
 */
import { randomInt, randomUUID } from 'node:crypto';
import type { Db } from './db';
import type { CharRow } from './domain';
import * as A from '../../../packages/core/src/arcade';
import * as V3C from '../../../packages/core/src/content_v3';
import {
  addGemToState,
  questAdd,
  type V3State,
} from '../../../packages/core/src/v3_rules';
import { Rng } from '../../../packages/core/src/rng';
import { MAIN_GEM_BY_ID, SUPPORT_GEM_BY_ID, type LifeKind } from '../../../packages/core/src/v3_content';

export const LIFE_COOLDOWN_MS = 3500;
export const LIFE_GRACE_MS = 120_000;

interface SessionRow {
  id: string;
  character_id: string;
  kind: string;
  skill: string;
  seed: number;
  plan: string;
  state: string;
  started_at: number;
  expires_at: number;
  claimed_at: number | null;
}

async function openSession(db: Db, characterId: string): Promise<SessionRow | undefined> {
  return db.get<SessionRow>(
    "SELECT * FROM arcade_sessions WHERE character_id = ? AND kind IN ('fishing','hunting') AND state = 'open' ORDER BY started_at DESC LIMIT 1",
    characterId,
  );
}

export async function lifeGuard(db: Db, characterId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const open = await openSession(db, characterId);
  if (open && Number(open.expires_at) > Date.now()) return { ok: false, error: 'LIFE_BUSY' };
  if (open) await db.run("UPDATE arcade_sessions SET state = 'abandoned' WHERE id = ? AND state = 'open'", open.id);
  const last = await db.get<{ claimed_at: number | null }>(
    "SELECT claimed_at FROM arcade_sessions WHERE character_id = ? AND kind IN ('fishing','hunting') AND state = 'claimed' ORDER BY claimed_at DESC LIMIT 1",
    characterId,
  );
  if (last?.claimed_at && Date.now() - Number(last.claimed_at) < LIFE_COOLDOWN_MS) return { ok: false, error: 'LIFE_COOLDOWN' };
  return { ok: true };
}

export interface LifeStartOut {
  ok: true;
  sessionId: string;
  kind: LifeKind;
  plan: A.MinePlan | A.FishPlan;
  startedAt: number;
  expiresAt: number;
  level: number;
}

export async function startLife(db: Db, ch: CharRow, st: V3State, kind: LifeKind): Promise<LifeStartOut | { ok: false; error: string }> {
  const g = await lifeGuard(db, ch.id);
  if (!g.ok) return g;
  const xp = kind === 'fishing' ? st.life.fishing : st.life.hunting;
  const level = V3C.skillLevelForXp(xp).level;
  const seed = randomInt(1, 2 ** 30);
  const plan = kind === 'fishing' ? A.fishingPlan(seed, level) : A.miningPlan(seed, level, 0);
  const now = Date.now();
  const id = randomUUID();
  const expiresAt = now + plan.durationMs + LIFE_GRACE_MS;
  await db.run(
    "INSERT INTO arcade_sessions (id, character_id, kind, skill, seed, plan, state, started_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)",
    id,
    ch.id,
    kind,
    kind,
    seed,
    JSON.stringify(plan),
    now,
    expiresAt,
  );
  st.activity = kind;
  return { ok: true, sessionId: id, kind, plan, startedAt: now, expiresAt, level };
}

export async function abandonLife(db: Db, ch: CharRow, st: V3State, sessionId: string): Promise<void> {
  await db.run("UPDATE arcade_sessions SET state = 'abandoned' WHERE id = ? AND character_id = ? AND state = 'open'", sessionId, ch.id);
  if (st.activity === 'fishing' || st.activity === 'hunting') st.activity = 'hunt';
}

export interface LifeClaimOut {
  ok: boolean;
  error?: string;
  result?: Record<string, unknown>;
  rewards?: Record<string, unknown>;
}

function rollRareLifeDrops(kind: LifeKind, qualityBp: number, rng: Rng): { shard: number; essence: number; gems: string[] } {
  const q = Math.max(0, Math.min(10000, qualityBp)) / 10000;
  let shard = 0;
  let essence = 0;
  const gems: string[] = [];
  if (rng.below(10000) < 300 + Math.round(500 * q)) shard += 1;
  if (rng.below(10000) < 1800 + Math.round(1200 * q)) essence += 1;
  if (rng.below(10000) < 90 + Math.round(60 * q)) {
    const rareMains = Object.values(MAIN_GEM_BY_ID).filter((g) => g.rarity === 'rare' && g.school !== 'ult');
    if (rareMains.length) gems.push(rareMains[rng.below(rareMains.length)].id);
  }
  if (rng.below(10000) < 30 + Math.round(20 * q)) {
    const rareSups = Object.values(SUPPORT_GEM_BY_ID).filter((g) => g.rarity === 'rare');
    if (rareSups.length) gems.push(rareSups[rng.below(rareSups.length)].id);
  }
  if (rng.below(10000) < 12) {
    const epicSups = Object.values(SUPPORT_GEM_BY_ID).filter((g) => g.rarity === 'epic');
    if (epicSups.length) gems.push(epicSups[rng.below(epicSups.length)].id);
  }
  void kind;
  return { shard, essence, gems };
}

export async function claimLife(db: Db, ch: CharRow, st: V3State, kind: LifeKind, sessionId: string, payload: unknown): Promise<LifeClaimOut> {
  const s = await db.get<SessionRow>('SELECT * FROM arcade_sessions WHERE id = ? AND character_id = ? AND kind = ?', sessionId, ch.id, kind);
  if (!s) return { ok: false, error: 'NO_SESSION' };
  if (s.state !== 'open') return { ok: false, error: 'ALREADY_CLAIMED' };
  if (Number(s.expires_at) < Date.now()) return { ok: false, error: 'SESSION_EXPIRED' };
  const plan = JSON.parse(s.plan) as A.MinePlan | A.FishPlan;
  const now = Date.now();
  const rng = new Rng((Number(s.seed) ^ (now & 0xffff)) >>> 0);
  let result: Record<string, unknown> = {};
  const rewards: Record<string, unknown> = { fish: 0, meat: 0, essence: 0, shard: 0, gems: [] as string[], xp: 0 };

  if (kind === 'fishing') {
    const fplan = plan as A.FishPlan;
    if (!Array.isArray(fplan.phases)) return { ok: false, error: 'BAD_PLAN' };
    const raw = (payload && typeof payload === 'object' ? (payload as { inputs?: unknown }).inputs : payload) as unknown;
    const clean: A.FishInput[] = [];
    for (const e of Array.isArray(raw) ? (raw as { t?: unknown; hold?: unknown }[]).slice(0, A.FISHING.maxInputs) : []) {
      const t = Math.round(Number(e?.t));
      if (!Number.isFinite(t)) continue;
      clean.push({ t, hold: Boolean(e?.hold) });
    }
    const sim = A.simulateFishing(fplan, clean);
    const fish = A.FISH_BY_ID[fplan.fishId] ?? A.FISH[0];
    const diff = A.FISH_DIFFICULTY[fish.difficulty] ?? A.FISH_DIFFICULTY.EASY;
    const level = V3C.skillLevelForXp(st.life.fishing).level;
    const sizeCm = sim.caught ? A.fishSize(fish, sim.perfBp ?? sim.ratioBp, Number(s.seed), level) : 0;
    const fr = sim.caught ? A.fishReward(fish, sim, sizeCm) : null;
    const qty = fr ? fr.fishQty : 0;
    const xp = fr ? fr.xp : Math.max(3, 5 + Math.round((sim.ratioBp / 10000) * 15));
    const extra = rollRareLifeDrops('fishing', sim.ratioBp, rng);
    rewards.fish = qty;
    rewards.xp = xp;
    rewards.essence = extra.essence;
    rewards.shard = extra.shard;
    rewards.gems = extra.gems;
    if (sim.caught) {
      questAdd(st, 'fishCatch', 1);
      await db.run(
        'INSERT INTO fish_catches (id, character_id, fish_id, size_cm, session_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        randomUUID(),
        ch.id,
        fish.id,
        sizeCm,
        sessionId,
        now,
      );
    }
    result = {
      kind: 'fishing',
      caught: sim.caught,
      ratioBp: sim.ratioBp,
      requiredBp: A.FISHING.passBp,
      inZoneMs: sim.inZoneMs,
      totalMs: sim.totalMs,
      breaks: sim.breaks,
      reachedMs: sim.reachedMs ?? null,
      perfBp: sim.perfBp ?? sim.ratioBp,
      sizeCm,
      bigBp: fr?.bigBp ?? 0,
      difficulty: fish.difficulty,
      difficultyLabel: diff.label,
      difficultyStars: diff.stars,
      fish: { id: fish.id, name: fish.name, pattern: fish.pattern, minCm: fish.minCm, maxCm: fish.maxCm, color: fish.color },
    };
  } else {
    const mplan = plan as A.MinePlan;
    if (!Array.isArray(mplan.targets)) return { ok: false, error: 'BAD_PLAN' };
    const raw = (payload && typeof payload === 'object' ? (payload as { hits?: unknown }).hits : payload) as unknown;
    const clean: A.MineHit[] = [];
    const seen = new Set<number>();
    for (const h of Array.isArray(raw) ? (raw as { i?: unknown; t?: unknown }[]).slice(0, (mplan.targets.length + 2) * 4) : []) {
      const i = Math.round(Number(h?.i));
      const t = Math.round(Number(h?.t));
      if (!Number.isFinite(i) || !Number.isFinite(t)) continue;
      if (t < -50 || t > mplan.durationMs + 300) continue;
      if (seen.has(i)) continue;
      seen.add(i);
      clean.push({ i, t });
      if (clean.length >= mplan.targets.length) break;
    }
    const res = A.scoreMining(mplan, clean);
    const ratio = res.ratioBp / 10000;
    const meat = Math.max(1, Math.round(2 + ratio * 5));
    const xp = Math.round(14 + ratio * 46);
    const extra = rollRareLifeDrops('hunting', res.ratioBp, rng);
    rewards.meat = meat;
    rewards.xp = xp;
    rewards.essence = extra.essence;
    rewards.shard = extra.shard;
    rewards.gems = extra.gems;
    questAdd(st, 'huntLife', 1);
    result = { kind: 'hunting', score: res.score, ratioBp: res.ratioBp, grade: res.grade, perfect: res.perfect, good: res.good, miss: res.miss, fakeHits: res.fakeHits, comboMax: res.comboMax };
  }

  // 보상 지급
  st.inv.fish = (st.inv.fish ?? 0) + Number(rewards.fish ?? 0);
  st.inv.meat = (st.inv.meat ?? 0) + Number(rewards.meat ?? 0);
  st.inv.essence = (st.inv.essence ?? 0) + Number(rewards.essence ?? 0);
  st.inv.shard = (st.inv.shard ?? 0) + Number(rewards.shard ?? 0);
  for (const g of rewards.gems as string[]) addGemToState(st, g, 1);
  if (kind === 'fishing') st.life.fishing += Number(rewards.xp ?? 0);
  else st.life.hunting += Number(rewards.xp ?? 0);
  st.activity = 'hunt';
  await db.run(
    "UPDATE arcade_sessions SET state = 'claimed', score = ?, ratio_bp = ?, claimed_at = ?, result = ? WHERE id = ? AND character_id = ? AND state = 'open'",
    Number((result as { score?: number }).score ?? 0),
    Number((result as { ratioBp?: number }).ratioBp ?? 0),
    now,
    JSON.stringify({ result, rewards }),
    sessionId,
    ch.id,
  );
  return { ok: true, result, rewards };
}
