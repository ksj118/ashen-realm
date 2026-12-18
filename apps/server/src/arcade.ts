/**
 * 4단계 아케이드 손컨 — 세션 발급·검증·보상 지급(서버 권위).
 *
 * 방어 원칙(브리프 1번)
 *  1) 세션은 서버가 만든다(계획·seed·목표 시각 모두 서버 생성 → 클라이언트는 그리기만).
 *  2) 수령은 **1회** — `UPDATE … WHERE state='open'` 의 적용행수로 원자 판정.
 *  3) 점수는 제출 입력으로 서버가 **다시 계산**하고, 이론 최대 점수로 상한을 건다.
 *  4) 만료(세션 길이 + 유예) 후에는 지급하지 않는다.
 *  5) 같은 종류의 연속 수령에는 짧은 쿨다운을 둔다(연타 파밍 방지).
 */
import { randomInt, randomUUID } from 'node:crypto';
import type { Db } from './db';
import type { CharRow } from './domain';
import { skillRateWithGrade, skillRow } from './gather';
import * as V3 from '../../../packages/core/src/content_v3';
import * as A from '../../../packages/core/src/arcade';

export const ARCADE_COOLDOWN_MS = 4000;
export const ARCADE_GRACE_MS = 120_000;

export type ArcadeKind = 'mining' | 'fishing' | 'promotion';

export interface StartOut {
  ok: true;
  sessionId: string;
  kind: ArcadeKind;
  skill: string;
  plan: A.MinePlan | A.FishPlan;
  startedAt: number;
  expiresAt: number;
  /** 승급 시험이면 시험 대상 단계 */
  milestone?: number;
  fish?: V3.SkillDef | null;
}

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
}

async function lastClaimAt(db: Db, characterId: string, kind: string): Promise<number> {
  const row = await db.get<{ claimed_at: number | null }>(
    'SELECT claimed_at FROM arcade_sessions WHERE character_id = ? AND kind = ? AND state = ? ORDER BY claimed_at DESC LIMIT 1',
    characterId,
    kind,
    'claimed',
  );
  return Number(row?.claimed_at ?? 0);
}

async function openSession(db: Db, characterId: string): Promise<SessionRow | undefined> {
  return db.get<SessionRow>(
    "SELECT * FROM arcade_sessions WHERE character_id = ? AND state = 'open' ORDER BY started_at DESC LIMIT 1",
    characterId,
  );
}

async function addMat(tx: Db, characterId: string, mat: string, qty: number): Promise<void> {
  if (!qty) return;
  await tx.run(
    'INSERT INTO materials (character_id, mat_id, qty) VALUES (?, ?, ?) ON CONFLICT(character_id, mat_id) DO UPDATE SET qty = materials.qty + excluded.qty',
    characterId,
    mat,
    Math.round(qty),
  );
}

async function addSkillXp(tx: Db, characterId: string, skill: string, xp: number, units: number): Promise<{ level: number; grade: number; xp: number }> {
  const row = await tx.get<{ xp: number; grade: number }>('SELECT xp, grade FROM skills WHERE character_id = ? AND skill_id = ?', characterId, skill);
  const before = Number(row?.xp ?? 0);
  const grade = Number(row?.grade ?? 0);
  const after = before + Math.max(0, Math.round(xp));
  if (row) await tx.run('UPDATE skills SET xp = ?, units = units + ? WHERE character_id = ? AND skill_id = ?', after, Math.max(0, Math.round(units)), characterId, skill);
  else await tx.run('INSERT INTO skills (character_id, skill_id, xp, gather_ms, units) VALUES (?, ?, ?, 0, ?)', characterId, skill, after, Math.max(0, Math.round(units)));
  return { level: V3.skillLevelForXp(after).level, grade, xp: after };
}

// --------------------------------------------------------------------------- 시작
export async function startMining(db: Db, ch: CharRow): Promise<StartOut> {
  const cur = await skillRow(db, ch.id, 'mining');
  const level = V3.skillLevelForXp(cur.xp).level;
  const seed = randomInt(1, 2 ** 30);
  const plan = A.miningPlan(seed, level, cur.grade);
  const now = Date.now();
  const id = randomUUID();
  await db.run(
    "INSERT INTO arcade_sessions (id, character_id, kind, skill, seed, plan, state, started_at, expires_at) VALUES (?, ?, 'mining', 'mining', ?, ?, 'open', ?, ?)",
    id,
    ch.id,
    seed,
    JSON.stringify(plan),
    now,
    now + plan.durationMs + ARCADE_GRACE_MS,
  );
  return { ok: true, sessionId: id, kind: 'mining', skill: 'mining', plan, startedAt: now, expiresAt: now + plan.durationMs + ARCADE_GRACE_MS };
}

export async function startFishing(db: Db, ch: CharRow): Promise<StartOut> {
  await skillRow(db, ch.id, 'fishing');
  const cur = await skillRow(db, ch.id, 'fishing');
  const level = V3.skillLevelForXp(cur.xp).level;
  const seed = randomInt(1, 2 ** 30);
  const plan = A.fishingPlan(seed, level);
  const now = Date.now();
  const id = randomUUID();
  await db.run(
    "INSERT INTO arcade_sessions (id, character_id, kind, skill, seed, plan, state, started_at, expires_at) VALUES (?, ?, 'fishing', 'fishing', ?, ?, 'open', ?, ?)",
    id,
    ch.id,
    seed,
    JSON.stringify(plan),
    now,
    now + plan.durationMs + ARCADE_GRACE_MS,
  );
  return {
    ok: true,
    sessionId: id,
    kind: 'fishing',
    skill: 'fishing',
    plan,
    startedAt: now,
    expiresAt: now + plan.durationMs + ARCADE_GRACE_MS,
    fish: V3.SKILL_BY_ID.fishing ?? null,
  };
}

export async function startPromotion(db: Db, ch: CharRow, skill: string): Promise<{ ok: false; error: string } | StartOut> {
  const def = V3.SKILL_BY_ID[skill];
  if (!def) return { ok: false, error: 'NO_SKILL' };
  const cur = await skillRow(db, ch.id, skill);
  const level = V3.skillLevelForXp(cur.xp).level;
  const milestone = A.promotionMilestone(cur.grade);
  if (milestone === null) return { ok: false, error: 'PROMOTION_MAX' };
  if (cur.grade >= A.PROMOTION.levels.length) return { ok: false, error: 'PROMOTION_MAX' };
  if (level < milestone) return { ok: false, error: `PROMOTION_NEED_LV${milestone}` };
  const seed = randomInt(1, 2 ** 30);
  const plan = A.promotionPlan(seed, level, cur.grade);
  const now = Date.now();
  const id = randomUUID();
  await db.run(
    "INSERT INTO arcade_sessions (id, character_id, kind, skill, seed, plan, state, started_at, expires_at) VALUES (?, ?, 'promotion', ?, ?, ?, 'open', ?, ?)",
    id,
    ch.id,
    skill,
    seed,
    JSON.stringify(plan),
    now,
    now + plan.durationMs + ARCADE_GRACE_MS,
  );
  return {
    ok: true,
    sessionId: id,
    kind: 'promotion',
    skill,
    plan,
    startedAt: now,
    expiresAt: now + plan.durationMs + ARCADE_GRACE_MS,
    milestone,
  };
}

/** 세션 포기(모달 닫기) — 열린 세션을 정리해 바로 다시 시작할 수 있게 한다. */
export async function abandonSession(db: Db, ch: CharRow, sessionId: string): Promise<void> {
  await db.run("UPDATE arcade_sessions SET state = 'abandoned' WHERE id = ? AND character_id = ? AND state = 'open'", sessionId, ch.id);
}

/** 새 세션을 열 수 있는지 — 열린 세션·쿨다운 검사. 만료된 열린 세션은 정리한다. */
export async function sessionGuard(db: Db, ch: CharRow, kind: ArcadeKind): Promise<{ ok: true } | { ok: false; error: string }> {
  const open = await openSession(db, ch.id);
  if (open && Number(open.expires_at) > Date.now()) return { ok: false, error: 'ARCADE_BUSY' };
  if (open) await db.run("UPDATE arcade_sessions SET state = 'abandoned' WHERE id = ? AND state = 'open'", open.id);
  const last = await lastClaimAt(db, ch.id, kind);
  if (last && Date.now() - last < ARCADE_COOLDOWN_MS) return { ok: false, error: 'ARCADE_COOLDOWN' };
  return { ok: true };
}

// --------------------------------------------------------------------------- 수령
interface ClaimOutcome {
  ok: boolean;
  error?: string;
  result?: Record<string, unknown>;
  rewards?: Record<string, unknown>;
}

async function loadSession(db: Db, ch: CharRow, sessionId: string, kind: ArcadeKind): Promise<SessionRow | undefined> {
  const s = await db.get<SessionRow>('SELECT * FROM arcade_sessions WHERE id = ? AND character_id = ? AND kind = ?', sessionId, ch.id, kind);
  return s;
}

export async function claimMining(db: Db, ch: CharRow, sessionId: string, hits: A.MineHit[]): Promise<ClaimOutcome> {
  const s = await loadSession(db, ch, sessionId, 'mining');
  if (!s) return { ok: false, error: 'NO_SESSION' };
  if (s.state !== 'open') return { ok: false, error: 'ALREADY_CLAIMED' };
  if (Number(s.expires_at) < Date.now()) return { ok: false, error: 'SESSION_EXPIRED' };
  const plan = JSON.parse(s.plan) as A.MinePlan;
  if (!Array.isArray(plan.targets)) return { ok: false, error: 'BAD_PLAN' };
  // 입력 상한 검증 — 같은 목표 중복 제출은 버리고, 목표 수 이상은 받지 않는다
  const clean: A.MineHit[] = [];
  const seenIdx = new Set<number>();
  for (const h of Array.isArray(hits) ? hits.slice(0, (plan.targets.length + 2) * 4) : []) {
    const i = Math.round(Number(h?.i));
    const t = Math.round(Number(h?.t));
    if (!Number.isFinite(i) || !Number.isFinite(t)) continue;
    if (t < -50 || t > plan.durationMs + 300) continue;
    if (seenIdx.has(i)) continue;
    seenIdx.add(i);
    clean.push({ i, t });
    if (clean.length >= plan.targets.length) break;
  }
  const result = A.scoreMining(plan, clean);
  const rate = skillRateWithGrade('mining', V3.skillLevelForXp((await skillRow(db, ch.id, 'mining')).xp).level, (await skillRow(db, ch.id, 'mining')).grade);
  const reward = A.mineReward(rate, result);
  let applied = 0;
  const now = Date.now();
  await db.tx(async (t) => {
    const upd = await t.run("UPDATE arcade_sessions SET state='claimed', score=?, ratio_bp=?, claimed_at=?, result=? WHERE id=? AND character_id=? AND state='open'", result.score, result.ratioBp, now, JSON.stringify({ reward, result }), sessionId, ch.id);
    applied = upd.changes;
    if (applied !== 1) return;
    await addMat(t, ch.id, reward.main, reward.mainQty);
    await addMat(t, ch.id, 'gem', reward.gem);
    await addMat(t, ch.id, 'shard', reward.shard);
    await addMat(t, ch.id, 'fabranium', reward.fabranium);
    await addSkillXp(t, ch.id, 'mining', reward.xp, reward.mainQty);
  });
  if (applied !== 1) return { ok: false, error: 'ALREADY_CLAIMED' };
  return { ok: true, result: result as unknown as Record<string, unknown>, rewards: reward as unknown as Record<string, unknown> };
}

export async function claimFishing(db: Db, ch: CharRow, sessionId: string, inputs: A.FishInput[]): Promise<ClaimOutcome> {
  const s = await loadSession(db, ch, sessionId, 'fishing');
  if (!s) return { ok: false, error: 'NO_SESSION' };
  if (s.state !== 'open') return { ok: false, error: 'ALREADY_CLAIMED' };
  if (Number(s.expires_at) < Date.now()) return { ok: false, error: 'SESSION_EXPIRED' };
  const plan = JSON.parse(s.plan) as A.FishPlan;
  if (!Array.isArray(plan.phases)) return { ok: false, error: 'BAD_PLAN' };
  const clean: A.FishInput[] = [];
  for (const e of Array.isArray(inputs) ? inputs.slice(0, A.FISHING.maxInputs) : []) {
    const t = Math.round(Number(e?.t));
    if (!Number.isFinite(t)) continue;
    clean.push({ t, hold: Boolean(e?.hold) });
  }
  const sim = A.simulateFishing(plan, clean);
  const fish = A.FISH_BY_ID[plan.fishId] ?? A.FISH[0];
  const diff = A.FISH_DIFFICULTY[fish.difficulty] ?? A.FISH_DIFFICULTY.EASY;
  const cur = await skillRow(db, ch.id, 'fishing');
  const level = V3.skillLevelForXp(cur.xp).level;
  const now = Date.now();
  let applied = 0;
  let sizeCm = 0;
  let reward: A.FishReward | null = null;
  // 제압률 100%(passBp=10000)에 도달한 순간에만 포획 성공 — 못 채우면 어획 0, 위로 소량 경험치만
  if (sim.caught) {
    sizeCm = A.fishSize(fish, sim.perfBp, Number(s.seed), level);
    reward = A.fishReward(fish, sim, sizeCm);
  }
  const xp = reward ? reward.xp : Math.max(3, 5 + Math.round((sim.ratioBp / 10000) * 15));
  await db.tx(async (t) => {
    const upd = await t.run(
      "UPDATE arcade_sessions SET state='claimed', score=?, ratio_bp=?, claimed_at=?, result=? WHERE id=? AND character_id=? AND state='open'",
      sim.inZoneMs,
      sim.ratioBp,
      now,
      JSON.stringify({ sim, sizeCm, reward }),
      sessionId,
      ch.id,
    );
    applied = upd.changes;
    if (applied !== 1) return;
    if (reward) {
      await addMat(t, ch.id, 'fish', reward.fishQty);
      await addMat(t, ch.id, 'shard', reward.shard);
      await addMat(t, ch.id, 'fabranium', reward.fabranium);
      await t.run(
        'INSERT INTO fish_catches (id, character_id, fish_id, size_cm, session_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        randomUUID(),
        ch.id,
        reward.fishId,
        reward.sizeCm,
        sessionId,
        now,
      );
    }
    await addSkillXp(t, ch.id, 'fishing', xp, reward ? reward.fishQty : 0);
  });
  if (applied !== 1) return { ok: false, error: 'ALREADY_CLAIMED' };
  return {
    ok: true,
    result: {
      caught: sim.caught,
      ratioBp: sim.ratioBp,
      requiredBp: A.FISHING.passBp,
      inZoneMs: sim.inZoneMs,
      totalMs: sim.totalMs,
      breaks: sim.breaks,
      reachedMs: sim.reachedMs,
      perfBp: sim.perfBp,
      sizeCm,
      difficulty: fish.difficulty,
      difficultyLabel: diff.label,
      difficultyStars: diff.stars,
      rewardBp: diff.rewardBp,
      fish: {
        id: fish.id,
        name: fish.name,
        pattern: fish.pattern,
        minCm: fish.minCm,
        maxCm: fish.maxCm,
        color: fish.color,
        difficulty: fish.difficulty,
        difficultyLabel: diff.label,
      },
    },
    rewards: { xp, ...(reward ?? {}) },
  };
}

export async function claimPromotion(db: Db, ch: CharRow, sessionId: string, hits: A.MineHit[]): Promise<ClaimOutcome> {
  const s = await loadSession(db, ch, sessionId, 'promotion');
  if (!s) return { ok: false, error: 'NO_SESSION' };
  if (s.state !== 'open') return { ok: false, error: 'ALREADY_CLAIMED' };
  if (Number(s.expires_at) < Date.now()) return { ok: false, error: 'SESSION_EXPIRED' };
  const plan = JSON.parse(s.plan) as A.MinePlan;
  const clean: A.MineHit[] = [];
  const seenIdx2 = new Set<number>();
  for (const h of Array.isArray(hits) ? hits.slice(0, (plan.targets.length + 2) * 4) : []) {
    const i = Math.round(Number(h?.i));
    const t = Math.round(Number(h?.t));
    if (!Number.isFinite(i) || !Number.isFinite(t)) continue;
    if (t < -50 || t > plan.durationMs + 300) continue;
    if (seenIdx2.has(i)) continue;
    seenIdx2.add(i);
    clean.push({ i, t });
    if (clean.length >= plan.targets.length) break;
  }
  const result = A.scoreMining(plan, clean);
  const passed = result.ratioBp >= A.PROMOTION.passBp;
  const cur = await skillRow(db, ch.id, s.skill);
  const now = Date.now();
  let applied = 0;
  let grade = cur.grade;
  await db.tx(async (t) => {
    const upd = await t.run(
      "UPDATE arcade_sessions SET state='claimed', score=?, ratio_bp=?, claimed_at=?, result=? WHERE id=? AND character_id=? AND state='open'",
      result.score,
      result.ratioBp,
      now,
      JSON.stringify({ passed, result }),
      sessionId,
      ch.id,
    );
    applied = upd.changes;
    if (applied !== 1) return;
    if (passed) {
      // 승급은 1단계만 오르고, 이미 지난 단계면 변동 없음(조건부 UPDATE 로 원자 처리)
      const upd2 = await t.run('UPDATE skills SET grade = grade + 1 WHERE character_id = ? AND skill_id = ? AND grade = ?', ch.id, s.skill, cur.grade);
      if (upd2.changes === 1) grade = cur.grade + 1;
    }
  });
  if (applied !== 1) return { ok: false, error: 'ALREADY_CLAIMED' };
  return {
    ok: true,
    result: { passed, ratioBp: result.ratioBp, score: result.score, perfect: result.perfect, good: result.good, miss: result.miss, grade },
    rewards: { grade, efficiencyBp: A.promotionEfficiencyBp(grade) },
  };
}
