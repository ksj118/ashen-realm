/**
 * 4단계 — 아케이드 손컨 생활(집중 채광 · 대어 낚시 · 승급 시험)의 **규칙 단일 출처**.
 *
 * 서버와 클라이언트가 이 파일을 같이 쓴다:
 *  - 서버는 계획(plan)을 만들어 세션에 저장하고, 제출된 입력으로 점수를 **다시 계산**한다(권위).
 *  - 클라이언트는 같은 plan 을 그려서 손맛을 내고, 판정 표시도 같은 함수로 한다.
 * 그래서 "화면에서 PERFECT 였는데 서버는 MISS" 가 구조적으로 생기지 않는다.
 *
 * 원칙
 *  - 정수 연산(bp = 1/10000)과 결정적 PRNG(mulberry32)만 쓴다 — 같은 seed → 같은 계획.
 *  - 판정 창(perfect/good)은 ms, 점수는 정수. 콤보 배수는 bp.
 *  - 보상 상한은 **이론 최대 점수**로 계산해 서버가 넘길 수 없게 한다.
 */

// --------------------------------------------------------------------------- PRNG
/** 문자열 → 32bit seed (FNV-1a). */
export function hashSeed(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0) || 7;
}

/** 결정적 PRNG — 같은 seed 면 서버·클라이언트가 같은 수열을 본다. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0 || 7;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

// --------------------------------------------------------------------------- 집중 채광 (osu! 스타일)
export const MINE = {
  /** 세션 길이 */
  durationMs: 20_000,
  /** 판정 창 — PERFECT ±45ms, GOOD ±110ms, 그 밖은 MISS */
  perfectMs: 45,
  goodMs: 110,
  /** 점수 */
  perfectScore: 300,
  goodScore: 100,
  /** 콤보 배수: 콤보 1당 +2%p, 최대 +50% */
  comboStepBp: 200,
  comboCap: 25,
  /** 가짜 약점을 때리면 콤보 초기화 + 감점 */
  fakePenalty: 60,
  /** 링이 줄어드는 시간(빠를수록 어렵다) */
  shrinkMsBase: 950,
} as const;

/** 이론 최대 점수(콤보 배수 상한 포함) — 보상/검증 상한의 근거. */
export function mineScoreCap(targetCount: number): number {
  const n = Math.max(0, Math.round(targetCount));
  let cap = 0;
  for (let k = 1; k <= n; k++) {
    cap += Math.round((MINE.perfectScore * (10000 + Math.min(MINE.comboCap, k) * MINE.comboStepBp)) / 10000);
  }
  return cap;
}

export interface MineTarget {
  /** 0부터의 순번(제출 hits 의 i) */
  i: number;
  /** 세션 시작 기준 ms */
  t: number;
  /** 보드 안 정규화 좌표 0~1 */
  x: number;
  y: number;
  /** 가짜 약점 — 때리면 감점 */
  fake: boolean;
}

export interface MinePlan {
  kind: 'mining' | 'promotion';
  durationMs: number;
  /** 링 축소 시간(ms) — 클라이언트 연출용 */
  shrinkMs: number;
  targets: MineTarget[];
  /** 숙련도·승급 단계에서 온 난이도(1.0~3.0) */
  difficulty: number;
  seed: number;
}

/**
 * 채광 계획 생성.
 * 레벨·승급이 오르면 목표 수가 늘고 간격이 짧아지며, 가짜 약점이 섞인다.
 */
export function miningPlan(seed: number, level: number, grade: number): MinePlan {
  const rng = mulberry32(seed);
  const lv = Math.max(1, Math.round(level));
  const g = Math.max(0, Math.round(grade));
  const difficulty = Math.min(3, 1 + lv / 40 + g * 0.12);
  const count = Math.min(18, 8 + Math.floor(lv / 10) + g);
  const durationMs = MINE.durationMs;
  const shrinkMs = Math.round(MINE.shrinkMsBase / difficulty);
  const gap = durationMs / (count + 1);
  const targets: MineTarget[] = [];
  let i = 0;
  for (let n = 0; n < count; n++) {
    const jitter = (rng() - 0.5) * gap * 0.45;
    const t = Math.round(gap * (n + 1) + jitter);
    targets.push({
      i: i++,
      t: Math.max(300, Math.min(durationMs - 300, t)),
      x: Math.round((0.12 + rng() * 0.76) * 1000) / 1000,
      y: Math.round((0.15 + rng() * 0.7) * 1000) / 1000,
      fake: false,
    });
  }
  const fakeCount = (lv >= 30 ? 3 : lv >= 20 ? 2 : lv >= 10 ? 1 : 0) + (g >= 3 ? 1 : 0);
  for (let f = 0; f < fakeCount; f++) {
    let t = Math.round(600 + rng() * (durationMs - 1200));
    for (let guard = 0; guard < 12; guard++) {
      const near = targets.some((x) => Math.abs(x.t - t) < 260);
      if (!near) break;
      t = Math.round(600 + rng() * (durationMs - 1200));
    }
    targets.push({
      i: i++,
      t,
      x: Math.round((0.12 + rng() * 0.76) * 1000) / 1000,
      y: Math.round((0.15 + rng() * 0.7) * 1000) / 1000,
      fake: true,
    });
  }
  targets.sort((a, b) => a.t - b.t || a.i - b.i);
  // 정렬 후에도 i 는 고유하다(클라이언트가 같은 번호로 제출).
  return { kind: 'mining', durationMs, shrinkMs, targets, difficulty, seed };
}

/** 승급 시험 — 짧고 가짜 약점 없는 채광 시험. */
export function promotionPlan(seed: number, level: number, grade: number): MinePlan {
  const rng = mulberry32(seed ^ 0x5f356495);
  const base = miningPlan(seed, Math.max(10, level), 0);
  const count = 8;
  const durationMs = 12_000;
  const gap = durationMs / (count + 1);
  const targets: MineTarget[] = [];
  for (let n = 0; n < count; n++) {
    const t = Math.round(gap * (n + 1) + (rng() - 0.5) * gap * 0.3);
    targets.push({
      i: n,
      t: Math.max(250, Math.min(durationMs - 300, t)),
      x: Math.round((0.15 + rng() * 0.7) * 1000) / 1000,
      y: Math.round((0.16 + rng() * 0.66) * 1000) / 1000,
      fake: false,
    });
  }
  return {
    kind: 'promotion',
    durationMs,
    shrinkMs: Math.round(base.shrinkMs * 0.9),
    targets,
    difficulty: Math.round((1.4 + grade * 0.1) * 100) / 100,
    seed,
  };
}

export interface MineHit {
  i: number;
  /** 세션 시작 기준 ms */
  t: number;
}

export interface MineResult {
  perfect: number;
  good: number;
  miss: number;
  fakeHits: number;
  comboMax: number;
  score: number;
  cap: number;
  /** 0~10000 */
  ratioBp: number;
  grade: 'S' | 'A' | 'B' | 'C';
}

/** 제출한 입력으로 점수를 다시 계산한다(서버 권위 · 클라이언트 표시 공용). */
export function scoreMining(plan: MinePlan, hits: MineHit[]): MineResult {
  const real = plan.targets.filter((t) => !t.fake);
  const byIndex = new Map<number, MineTarget>();
  for (const t of plan.targets) byIndex.set(t.i, t);
  const used = new Set<number>();
  const seenHit = new Set<number>();
  let perfect = 0;
  let good = 0;
  let miss = 0;
  let fakeHits = 0;
  let combo = 0;
  let comboMax = 0;
  let score = 0;
  let penalty = 0;
  const judged = new Set<number>();
  const sorted = [...hits].sort((a, b) => a.t - b.t);
  for (const h of sorted) {
    if (!Number.isFinite(h.i) || !Number.isFinite(h.t)) continue;
    const target = byIndex.get(Math.round(h.i));
    if (!target || seenHit.has(target.i)) continue;
    seenHit.add(target.i);
    if (target.fake) {
      // 가짜 약점은 콤보를 끊고 감점한다. 감점은 마지막에 한 번에 빼서
      // (앞쪽에서 때려도) 0 밑으로 내려가 사라지지 않게 한다.
      fakeHits += 1;
      combo = 0;
      penalty += MINE.fakePenalty;
      continue;
    }
    const dt = Math.abs(Math.round(h.t) - target.t);
    if (dt <= MINE.perfectMs) {
      combo += 1;
      perfect += 1;
      score += Math.round((MINE.perfectScore * (10000 + Math.min(MINE.comboCap, combo) * MINE.comboStepBp)) / 10000);
    } else if (dt <= MINE.goodMs) {
      combo += 1;
      good += 1;
      score += Math.round((MINE.goodScore * (10000 + Math.min(MINE.comboCap, combo) * MINE.comboStepBp)) / 10000);
    } else {
      combo = 0;
      miss += 1;
    }
    judged.add(target.i);
    comboMax = Math.max(comboMax, combo);
    if (used.size > real.length + plan.targets.length) break;
  }
  for (const t of real) {
    if (!judged.has(t.i)) miss += 1;
  }
  score = Math.max(0, score - penalty);
  const cap = mineScoreCap(real.length);
  const ratioBp = cap > 0 ? Math.min(10000, Math.round((score / cap) * 10000)) : 0;
  const grade: MineResult['grade'] = ratioBp >= 9200 ? 'S' : ratioBp >= 7800 ? 'A' : ratioBp >= 6000 ? 'B' : 'C';
  return { perfect, good, miss, fakeHits, comboMax, score, cap, ratioBp, grade };
}

/** 집중 채광 보상 — 같은 시간 자동 채집의 2~3배 + 희귀 재료. */
export interface MineReward {
  main: string;
  mainQty: number;
  gem: number;
  shard: number;
  fabranium: number;
  xp: number;
  /** 자동 채집 대비 배수(bp) */
  multBp: number;
}

/** 집중 1회 = 자동 채집 10분 분량으로 환산(손컨 보상의 기준 시간). */
export const FOCUS_MINUTES = 10;

export function mineReward(unitsPerHour: number, result: MineResult): MineReward {
  const base = Math.floor((unitsPerHour * FOCUS_MINUTES) / 60);
  const r = result.ratioBp / 10000;
  const multBp = Math.round((2000 + 1000 * r) / 100) * 100; // 2000~3000 (2.00~3.00배)
  const mainQty = Math.max(1, Math.floor((base * multBp) / 1000));
  const gem = result.ratioBp >= 5000 ? 1 : 0;
  const shard = 1 + Math.floor((result.ratioBp / 10000) * 3);
  const fabranium = result.ratioBp >= 8500 ? 1 : 0;
  return { main: 'ore', mainQty, gem, shard, fabranium, xp: Math.max(1, mainQty), multBp };
}

// --------------------------------------------------------------------------- 대어 낚시
export type FishPattern = 'CALM' | 'FAST' | 'STRONG' | 'HOLD' | 'FEINT';

export interface FishDef {
  id: string;
  name: string;
  pattern: FishPattern;
  /** cm */
  minCm: number;
  maxCm: number;
  tier: number;
  color: string;
  desc: string;
}

export const FISH: FishDef[] = [
  { id: 'silver_trout', name: '은빛 송어', pattern: 'CALM', minCm: 22, maxCm: 48, tier: 1, color: '#cfe6ff', desc: '잔잔한 물살 — 천천히 따라가면 된다.' },
  { id: 'blue_bass', name: '푸른 농어', pattern: 'FAST', minCm: 30, maxCm: 72, tier: 2, color: '#7fd3ff', desc: '빠르게 흔들린다 — 짧게 끌어올려라.' },
  { id: 'ash_catfish', name: '잿빛 메기', pattern: 'STRONG', minCm: 45, maxCm: 110, tier: 2, color: '#c9b8a4', desc: '아래로 강하게 버틴다 — 버티는 힘이 중요.' },
  { id: 'abyss_sturgeon', name: '심연 철갑상어', pattern: 'HOLD', minCm: 90, maxCm: 210, tier: 3, color: '#9fe8d0', desc: '좁은 안전 구간을 오래 유지해야 한다.' },
  { id: 'bait_thief', name: '미끼 도둑', pattern: 'FEINT', minCm: 15, maxCm: 40, tier: 2, color: '#ffc7a1', desc: '갑자기 방향을 바꾼다 — 페인트를 읽어라.' },
  { id: 'dragonscale_carp', name: '용비늘 잉어', pattern: 'FEINT', minCm: 120, maxCm: 280, tier: 4, color: '#ffd977', desc: '전설의 대어 — 크기 기록의 정점.' },
];

export const FISH_BY_ID: Record<string, FishDef> = Object.fromEntries(FISH.map((f) => [f.id, f]));

export interface FishPhase {
  kind: FishPattern;
  from: number;
  to: number;
  /** 안전 구간 중심 곡선 파라미터 */
  c0: number;
  c1: number;
  /** 흔들림 주기(ms, FAST 전용) */
  periodMs: number;
  /** 안전 구간 반폭(0~1) */
  width: number;
}

export interface FishPlan {
  fishId: string;
  durationMs: number;
  phases: FishPhase[];
  seed: number;
  /** 제압 성공 기준(bp) */
  passBp: number;
}

export const FISHING = {
  holdPerSec: 0.55,
  releasePerSec: 0.45,
  stepMs: 50,
  start: 0.5,
  passBp: 4000,
  maxInputs: 400,
} as const;

/** 어종별 패턴으로 단계(phase)를 만든다. */
export function fishingPlan(seed: number, level: number): FishPlan {
  const rng = mulberry32(seed);
  const lv = Math.max(1, Math.round(level));
  // 티어가 높은 어종일수록 자주 등장(숙련도 보정)
  const pool = FISH.filter((f) => f.tier <= Math.min(4, 1 + Math.floor(lv / 12) + 1));
  const pick = pool[Math.floor(rng() * pool.length)] ?? FISH[0];
  const phaseCount = 5;
  const phases: FishPhase[] = [];
  const kinds: FishPattern[] = [pick.pattern, 'CALM', pick.pattern, pick.pattern === 'HOLD' ? 'FAST' : 'STRONG', pick.pattern];
  let t = 0;
  for (let n = 0; n < phaseCount; n++) {
    const kind = n === 1 && rng() < 0.5 ? 'FAST' : kinds[n];
    const len = Math.round(1500 + rng() * 900);
    phases.push(makePhase(kind, t, t + len, rng));
    t += len;
  }
  return { fishId: pick.id, durationMs: t, phases, seed, passBp: FISHING.passBp };
}

function makePhase(kind: FishPattern, from: number, to: number, rng: () => number): FishPhase {
  const wobble = (rng() - 0.5) * 0.12;
  switch (kind) {
    case 'FAST':
      return { kind, from, to, c0: 0.5 + wobble, c1: 0.5, periodMs: 1300, width: 0.135 };
    case 'STRONG':
      return { kind, from, to, c0: 0.24 + wobble, c1: 0.78, periodMs: 0, width: 0.15 };
    case 'HOLD':
      return { kind, from, to, c0: 0.72 + wobble, c1: 0.58, periodMs: 0, width: 0.1 };
    case 'FEINT':
      return { kind, from, to, c0: 0.36 + wobble, c1: 0.68, periodMs: 0, width: 0.125 };
    case 'CALM':
    default:
      return { kind: 'CALM', from, to, c0: 0.5 + wobble, c1: 0.5, periodMs: 2600, width: 0.17 };
  }
}

/** 시각(ms)의 안전 구간 중심과 반폭. */
export function tensionAt(plan: FishPlan, ms: number): { center: number; width: number } {
  const t = Math.max(0, Math.min(plan.durationMs, ms));
  const phase = plan.phases.find((p) => t >= p.from && t < p.to) ?? plan.phases[plan.phases.length - 1];
  if (!phase) return { center: 0.5, width: 0.15 };
  const k = phase.to > phase.from ? (t - phase.from) / (phase.to - phase.from) : 0;
  let center: number;
  if (phase.kind === 'FAST') {
    center = phase.c0 + Math.sin((t / phase.periodMs) * Math.PI * 2) * 0.26;
  } else if (phase.kind === 'STRONG') {
    center = phase.c0 + (phase.c1 - phase.c0) * k;
  } else if (phase.kind === 'HOLD') {
    center = phase.c0 + (phase.c1 - phase.c0) * k;
  } else if (phase.kind === 'FEINT') {
    const mid = (phase.from + phase.to) / 2;
    center = t < mid ? phase.c0 : phase.c1;
  } else {
    center = phase.c0 + Math.sin((t / phase.periodMs) * Math.PI * 2) * 0.08;
  }
  return { center: clamp01(center), width: phase.width };
}

export interface FishInput {
  t: number;
  hold: boolean;
}

export interface FishSim {
  /** 안전 구간 유지 시간(ms) */
  inZoneMs: number;
  totalMs: number;
  /** 장력이 0/1 로 끊긴 횟수 */
  breaks: number;
  /** 0~10000 */
  ratioBp: number;
  caught: boolean;
  /** 마지막 장력 */
  finalTension: number;
}

/** 제출한 입력(누름/뗌)으로 장력 시뮬레이션을 다시 돌린다(서버 권위). */
export function simulateFishing(plan: FishPlan, inputs: FishInput[]): FishSim {
  const sorted = [...inputs]
    .filter((x) => Number.isFinite(x.t) && x.t >= -50 && x.t <= plan.durationMs + 500)
    .sort((a, b) => a.t - b.t);
  const step = FISHING.stepMs;
  let tension: number = FISHING.start;
  let inZone = 0;
  let total = 0;
  let breaks = 0;
  let hi = 0;
  let holding = false;
  for (let t = 0; t < plan.durationMs; t += step) {
    while (hi < sorted.length && sorted[hi].t <= t) {
      holding = sorted[hi].hold;
      hi += 1;
    }
    tension += ((holding ? FISHING.holdPerSec : -FISHING.releasePerSec) * step) / 1000;
    if (tension <= 0 || tension >= 1) {
      breaks += 1;
      tension = Math.max(0.02, Math.min(0.98, tension));
    }
    const zone = tensionAt(plan, t);
    if (Math.abs(tension - zone.center) <= zone.width) inZone += step;
    total += step;
  }
  const ratioBp = total > 0 ? Math.round((inZone / total) * 10000) : 0;
  return { inZoneMs: inZone, totalMs: total, breaks, ratioBp, caught: ratioBp >= plan.passBp, finalTension: tension };
}

/**
 * 연습/E2E용 입력 생성기 — 안전 구간 중심을 향해 누름/뗌을 고르는 **탐욕 정책**.
 * 사람이 하는 것과 같은 규칙(50ms 격자·같은 물리)으로 입력을 만들어 서버에 제출한다.
 * (클라이언트는 패턴을 그리려면 어차피 전체 곡선을 알기 때문에, 이것은 '완벽 플레이'의 상한을 검증하는 용도다.)
 */
export function autoFishInputs(plan: FishPlan): FishInput[] {
  const out: FishInput[] = [{ t: 0, hold: false }];
  let tension: number = FISHING.start;
  let holding = false;
  for (let t = 0; t < plan.durationMs; t += FISHING.stepMs) {
    const zone = tensionAt(plan, t);
    const holdNext = Math.min(1, tension + (FISHING.holdPerSec * FISHING.stepMs) / 1000);
    const relNext = Math.max(0, tension - (FISHING.releasePerSec * FISHING.stepMs) / 1000);
    const want = Math.abs(holdNext - zone.center) < Math.abs(relNext - zone.center);
    if (want !== holding) {
      out.push({ t: t + 1, hold: want });
      holding = want;
    }
    tension = want ? holdNext : relNext;
  }
  return out;
}

/** 잡은 물고기 크기(cm) — 제압률·숙련도·운으로 결정된다. */
export function fishSize(fish: FishDef, ratioBp: number, seed: number, level: number): number {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const r = clamp01(ratioBp / 10000);
  const lvBonus = Math.min(0.12, Math.max(0, level) / 500);
  const factor = clamp01(0.3 + 0.7 * Math.pow(r, 0.7) + lvBonus);
  const roll = 0.94 + rng() * 0.12;
  const cm = fish.minCm + (fish.maxCm - fish.minCm) * factor * roll;
  return Math.max(fish.minCm, Math.min(fish.maxCm, Math.round(cm)));
}

export interface FishReward {
  fishId: string;
  sizeCm: number;
  fishQty: number;
  shard: number;
  fabranium: number;
  xp: number;
  /** 대어 기준(maxCm 대비 bp) */
  bigBp: number;
}

export function fishReward(fish: FishDef, sim: FishSim, sizeCm: number): FishReward {
  const bigBp = Math.round((sizeCm / fish.maxCm) * 10000);
  const fishQty = 1 + Math.floor((sim.ratioBp / 10000) * 3);
  return {
    fishId: fish.id,
    sizeCm,
    fishQty,
    shard: 1 + Math.floor((sim.ratioBp / 10000) * 2),
    fabranium: bigBp >= 9000 ? 1 : 0,
    xp: 15 + Math.round((sim.ratioBp / 10000) * 45),
    bigBp,
  };
}

// --------------------------------------------------------------------------- 승급
export const PROMOTION = {
  /** 통과 기준(제압률 bp) */
  passBp: 6000,
  /** 승급 단계별 레벨 문턱 */
  levels: [10, 20, 30, 40, 50],
  /** 승급 1단계당 자동·오프라인 채집 효율 +8% */
  efficiencyStepBp: 800,
} as const;

export function promotionMilestone(grade: number): number | null {
  return PROMOTION.levels[grade] ?? null;
}

/** 승급 단계에 따른 채집 효율 배수(bp) — 자동·오프라인 공통. */
export function promotionEfficiencyBp(grade: number): number {
  return 10000 + Math.max(0, grade) * PROMOTION.efficiencyStepBp;
}
