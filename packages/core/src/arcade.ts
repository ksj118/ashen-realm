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
export type FishDifficulty = 'EASY' | 'NORMAL' | 'HARD' | 'EXTREME' | 'LEGEND';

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
  /** 어종별 난이도 등급(쉬움→전설 5단계) */
  difficulty: FishDifficulty;
}

export interface FishDifficultyMeta {
  label: string;
  stars: number;
  widthMul: number;
  /** 물고기 움직임 속도 배수 */
  speedMul: number;
  /** 리그 제한 시간(ms) */
  durationMs: number;
  /** 안전 구간 유지 시 제압률 상승(bp/초) */
  gainBpPerSec: number;
  /** 안전 구간 이탈 시 제압률 하락(bp/초) */
  decayBpPerSec: number;
  /** 장력이 0/100% 로 끊길 때 제압률 패널티(bp) */
  breakPenaltyBp: number;
  /** 포획 보상 배수(bp) */
  rewardBp: number;
  color: string;
}

export const FISH_DIFFICULTY: Record<FishDifficulty, FishDifficultyMeta> = {
  EASY: { label: '쉬움', stars: 1, widthMul: 1.85, speedMul: 0.75, durationMs: 18000, gainBpPerSec: 900, decayBpPerSec: 250, breakPenaltyBp: 400, rewardBp: 10000, color: '#6ee7a8' },
  NORMAL: { label: '보통', stars: 2, widthMul: 1.32, speedMul: 1.0, durationMs: 20000, gainBpPerSec: 900, decayBpPerSec: 400, breakPenaltyBp: 600, rewardBp: 12500, color: '#7fd3ff' },
  HARD: { label: '어려움', stars: 3, widthMul: 0.94, speedMul: 1.06, durationMs: 22000, gainBpPerSec: 920, decayBpPerSec: 480, breakPenaltyBp: 800, rewardBp: 16000, color: '#ffd166' },
  EXTREME: { label: '극악', stars: 4, widthMul: 0.8, speedMul: 1.12, durationMs: 24000, gainBpPerSec: 940, decayBpPerSec: 560, breakPenaltyBp: 1000, rewardBp: 22000, color: '#ff8a5c' },
  LEGEND: { label: '전설', stars: 5, widthMul: 0.68, speedMul: 1.2, durationMs: 26000, gainBpPerSec: 960, decayBpPerSec: 640, breakPenaltyBp: 1200, rewardBp: 30000, color: '#c084fc' },
};

export const FISH: FishDef[] = [
  { id: 'crucian_carp', name: '붕어', pattern: 'CALM', minCm: 12, maxCm: 38, tier: 1, difficulty: 'EASY', color: '#d9c27a', desc: '잔잔한 물살 — 초록 띠가 넓고 천천히 움직인다.' },
  { id: 'sweetfish', name: '은어', pattern: 'CALM', minCm: 15, maxCm: 42, tier: 1, difficulty: 'EASY', color: '#cfe6ff', desc: '은빛 몸으로 느긋하게 오간다 — 누구나 쉽게 100% 제압.' },
  { id: 'rainbow_trout', name: '무지개 송어', pattern: 'FAST', minCm: 25, maxCm: 58, tier: 2, difficulty: 'NORMAL', color: '#9be7ff', desc: '물결을 타고 고르게 흔들린다 — 짧게 끌어올려라.' },
  { id: 'blue_bass', name: '푸른 농어', pattern: 'FAST', minCm: 30, maxCm: 72, tier: 2, difficulty: 'NORMAL', color: '#7fd3ff', desc: '빠르게 흔들린다 — 안전 띠가 그리 넓지 않다.' },
  { id: 'golden_carp', name: '황금 잉어', pattern: 'FEINT', minCm: 45, maxCm: 110, tier: 3, difficulty: 'HARD', color: '#ffd977', desc: '좁은 띠 안에서 갑자기 방향을 바꾼다 — 페인트를 읽어라.' },
  { id: 'deep_eel', name: '심해 장어', pattern: 'STRONG', minCm: 60, maxCm: 150, tier: 3, difficulty: 'HARD', color: '#a5b4fc', desc: '좁은 안전 구간을 빠르게 가로지른다 — 놓치면 순식간에 빠진다.' },
  { id: 'abyss_sturgeon', name: '심연 철갑상어', pattern: 'HOLD', minCm: 90, maxCm: 210, tier: 4, difficulty: 'EXTREME', color: '#9fe8d0', desc: '극악 — 아주 좁은 띠를 급가속으로 흔들며 오래 버틴다.' },
  { id: 'bait_thief', name: '미끼 도둑', pattern: 'FEINT', minCm: 15, maxCm: 40, tier: 4, difficulty: 'EXTREME', color: '#ffc7a1', desc: '극악 — 연속 페인트로 좁은 띠를 순간이동하듯 바꾼다.' },
  { id: 'dragonscale_carp', name: '용비늘 잉어', pattern: 'FEINT', minCm: 120, maxCm: 280, tier: 5, difficulty: 'LEGEND', color: '#ffd977', desc: '전설의 대어 — 좁고 빠른 페인트를 버텨내면 보상과 기록이 크다.' },
  { id: 'legend_abyss', name: '전설 심해어', pattern: 'FAST', minCm: 160, maxCm: 340, tier: 5, difficulty: 'LEGEND', color: '#c084fc', desc: '전설 — 급가속과 페인트가 겹친다. 100% 제압 성공 시 최고 보상.' },
];

export const FISH_BY_ID: Record<string, FishDef> = Object.fromEntries(FISH.map((f) => [f.id, f]));

export interface FishPhase {
  kind: FishPattern;
  from: number;
  to: number;
  /** 안전 구간 중심 곡선 파라미터 */
  c0: number;
  c1: number;
  /** 흔들림 주기(ms, FAST·CALM) */
  periodMs: number;
  /** 흔들림 진폭(0~1, FAST·CALM) */
  amp?: number;
  /** 페인트(FEINT) 시 중심이 순서대로 튀는 값들 */
  feint?: number[];
  /** 안전 구간 반폭(0~1) */
  width: number;
}

export interface FishPlan {
  fishId: string;
  durationMs: number;
  phases: FishPhase[];
  seed: number;
  /** 제압 성공 기준(bp) — 10000 = 100% */
  passBp: number;
  /** 난이도 등급 */
  difficulty?: FishDifficulty;
  /** 안전 구간 유지 시 제압률 상승(bp/초) */
  gainBpPerSec?: number;
  /** 안전 구간 이탈 시 제압률 하락(bp/초) */
  decayBpPerSec?: number;
  /** 장력 끊김 패널티(bp) */
  breakPenaltyBp?: number;
}

export const FISHING = {
  holdPerSec: 0.55,
  releasePerSec: 0.45,
  stepMs: 50,
  start: 0.5,
  /** 제압률 100% 달성 시에만 포획 성공 */
  passBp: 10000,
  maxInputs: 600,
} as const;

const DIFF_SEQ: Record<FishDifficulty, FishPattern[]> = {
  EASY: ['CALM', 'CALM', 'CALM', 'CALM', 'CALM', 'CALM'],
  NORMAL: ['CALM', 'FAST', 'CALM', 'FAST', 'CALM', 'FAST', 'CALM'],
  HARD: ['FAST', 'FEINT', 'CALM', 'FAST', 'STRONG', 'FEINT', 'CALM', 'FAST'],
  EXTREME: ['FAST', 'FEINT', 'FAST', 'HOLD', 'FEINT', 'FAST', 'STRONG', 'FEINT', 'FAST'],
  LEGEND: ['FAST', 'FEINT', 'FAST', 'HOLD', 'FEINT', 'FAST', 'STRONG', 'FEINT', 'FAST', 'FEINT'],
};

/** 어종별 난이도·패턴으로 계획을 만든다. */
export function fishingPlan(seed: number, level: number): FishPlan {
  const rng = mulberry32(seed);
  const lv = Math.max(1, Math.round(level));
  const allowed = FISH.filter((f) => {
    if (f.difficulty === 'HARD') return lv >= 5;
    if (f.difficulty === 'EXTREME') return lv >= 12;
    if (f.difficulty === 'LEGEND') return lv >= 20;
    return true;
  });
  const weights: Record<FishDifficulty, number> = {
    EASY: lv >= 10 ? 24 : 42,
    NORMAL: 30,
    HARD: lv >= 5 ? 20 : 0,
    EXTREME: lv >= 12 ? 11 : 0,
    LEGEND: lv >= 20 ? 5 : 0,
  };
  let total = 0;
  for (const f of allowed) total += weights[f.difficulty];
  let r = rng() * total;
  let pick = allowed[0] ?? FISH[0];
  for (const f of allowed) {
    r -= weights[f.difficulty];
    if (r <= 0) {
      pick = f;
      break;
    }
  }
  const meta = FISH_DIFFICULTY[pick.difficulty];
  const seq = DIFF_SEQ[pick.difficulty].map((k) => (k === 'CALM' || k === 'FAST' ? k : k)).slice();
  // 어종 대표 패턴이 앞쪽에 오도록 첫 단계 교체(난이도 서열은 유지)
  if (seq[0] !== pick.pattern && pick.pattern !== 'FEINT') seq[0] = pick.pattern;
  const durationMs = meta.durationMs;
  const count = seq.length;
  const base = Math.floor(durationMs / count);
  const phases: FishPhase[] = [];
  let t = 0;
  for (let n = 0; n < count; n++) {
    const len = n === count - 1 ? durationMs - t : base;
    const kind = seq[n];
    // 첫 단계는 어종 패턴 그대로(하지만 FEINT 계열이 아닌 일반 어종은 패턴 유지)
    phases.push(makePhase(kind, t, t + len, rng, meta));
    t += len;
  }
  return {
    fishId: pick.id,
    durationMs,
    phases,
    seed,
    passBp: FISHING.passBp,
    difficulty: pick.difficulty,
    gainBpPerSec: meta.gainBpPerSec,
    decayBpPerSec: meta.decayBpPerSec,
    breakPenaltyBp: meta.breakPenaltyBp,
  };
}

function makePhase(kind: FishPattern, from: number, to: number, rng: () => number, meta: FishDifficultyMeta): FishPhase {
  const wobble = (rng() - 0.5) * 0.1;
  const widthMul = meta.widthMul;
  const sp = meta.speedMul;
  switch (kind) {
    case 'FAST':
      return {
        kind,
        from,
        to,
        c0: 0.5 + wobble,
        c1: 0.5,
        periodMs: Math.round(1900 / sp),
        amp: 0.14 + (sp - 1) * 0.25,
        width: 0.135 * widthMul,
      };
    case 'STRONG':
      return { kind, from, to, c0: 0.24 + wobble, c1: 0.78 + (rng() - 0.5) * 0.06, periodMs: 0, width: 0.15 * widthMul };
    case 'HOLD':
      return { kind, from, to, c0: 0.72 + wobble, c1: 0.58, periodMs: 0, width: 0.1 * widthMul };
    case 'FEINT': {
      const a = 0.34 + wobble;
      const b = 0.68 + wobble * 0.5;
      let feint: number[];
      if (meta.stars >= 4) feint = [a, b, 0.46 + wobble * 0.5];
      else feint = [a, b];
      return { kind, from, to, c0: a, c1: b, periodMs: 0, feint, width: 0.125 * widthMul };
    }
    case 'CALM':
    default:
      return {
        kind: 'CALM',
        from,
        to,
        c0: 0.5 + wobble * 0.8,
        c1: 0.5,
        periodMs: Math.round(2600 / sp),
        amp: 0.08,
        width: 0.17 * widthMul,
      };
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
    center = phase.c0 + Math.sin((t / phase.periodMs) * Math.PI * 2) * (phase.amp ?? 0.26);
  } else if (phase.kind === 'STRONG') {
    center = phase.c0 + (phase.c1 - phase.c0) * k;
  } else if (phase.kind === 'HOLD') {
    center = phase.c0 + (phase.c1 - phase.c0) * k;
  } else if (phase.kind === 'FEINT') {
    const pts = phase.feint ?? [phase.c0, phase.c1];
    const idx = Math.min(pts.length - 1, Math.max(0, Math.floor(k * pts.length)));
    center = pts[idx];
  } else {
    center = phase.c0 + Math.sin((t / phase.periodMs) * Math.PI * 2) * (phase.amp ?? 0.08);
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
  /** 제압률(bp) — 10000(100%) 도달 시 즉시 포획 */
  ratioBp: number;
  caught: boolean;
  /** 마지막 장력 */
  finalTension: number;
  /** 포획 성공 시점(ms) — 실패면 0 */
  reachedMs: number;
  /** 숙련도(안전 유지율 - 장력 끊김 패널티, bp) — 크기·수량 보상에 사용 */
  perfBp: number;
}

/**
 * 제출한 입력(누름/뗌)으로 장력·제압률을 다시 돌린다(서버 권위).
 * 제압률이 100%(10000bp)에 도달하는 순간 그 시점에서 즉시 포획 성공으로 끝난다.
 * 제한 시간 안에 100%에 못 미치면 실패다.
 * capMs 를 주면 그 시점까지만 진행한 중간 상태를 돌려준다(클라이언트 실시간 표시용).
 */
export function simulateFishing(plan: FishPlan, inputs: FishInput[], capMs?: number): FishSim {
  const sorted = [...inputs]
    .filter((x) => Number.isFinite(x.t) && x.t >= -50 && x.t <= plan.durationMs + 500)
    .sort((a, b) => a.t - b.t);
  const step = FISHING.stepMs;
  const gain = plan.gainBpPerSec ?? 900;
  const decay = plan.decayBpPerSec ?? 400;
  const penalty = plan.breakPenaltyBp ?? 600;
  const gainStep = Math.round((gain * step) / 1000);
  const decayStep = Math.round((decay * step) / 1000);
  const limit = Math.max(0, Math.min(plan.durationMs, capMs ?? plan.durationMs));
  let tension: number = FISHING.start;
  let inZone = 0;
  let total = 0;
  let breaks = 0;
  let hi = 0;
  let holding = false;
  let suppressBp = 0;
  let caught = false;
  let reachedMs = 0;
  for (let t = 0; t < limit; t += step) {
    while (hi < sorted.length && sorted[hi].t <= t) {
      holding = sorted[hi].hold;
      hi += 1;
    }
    tension += ((holding ? FISHING.holdPerSec : -FISHING.releasePerSec) * step) / 1000;
    if (tension <= 0 || tension >= 1) {
      breaks += 1;
      tension = Math.max(0.02, Math.min(0.98, tension));
      suppressBp = Math.max(0, suppressBp - penalty);
    }
    const zone = tensionAt(plan, t);
    const inZoneNow = Math.abs(tension - zone.center) <= zone.width;
    if (inZoneNow) {
      inZone += step;
      suppressBp += gainStep;
    } else {
      suppressBp -= decayStep;
    }
    suppressBp = Math.max(0, Math.min(10000, suppressBp));
    total += step;
    if (suppressBp >= FISHING.passBp) {
      caught = true;
      reachedMs = t + step;
      break;
    }
  }
  const ratioBp = suppressBp;
  const perfBp = total > 0 ? Math.max(0, Math.min(10000, Math.round((inZone / total) * 10000) - breaks * 300)) : 0;
  return { inZoneMs: inZone, totalMs: total, breaks, ratioBp, caught, finalTension: tension, reachedMs, perfBp };
}

/**
 * 연습/E2E용 입력 생성기 — 안전 구간 중심을 향해 누름/뗌을 고르는 **탐욕 정책**.
 * 사람이 하는 것과 같은 규칙(50ms 격자·같은 물리)으로 입력을 만들어 서버에 제출한다.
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

/** 잡은 물고기 크기(cm) — 숙련도·숙련 레벨·운으로 결정된다. ratioBp 자리에 perfBp 를 넣는다. */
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
  /** 난이도 보상 배수(bp) */
  rewardBp: number;
}

export function fishReward(fish: FishDef, sim: FishSim, sizeCm: number): FishReward {
  const diff = FISH_DIFFICULTY[fish.difficulty] ?? FISH_DIFFICULTY.EASY;
  const scale = diff.rewardBp / 10000;
  const perf = sim.perfBp ?? sim.ratioBp;
  const per = perf / 10000;
  const bigBp = Math.round((sizeCm / fish.maxCm) * 10000);
  const fishQty = Math.max(1, Math.round((1 + Math.floor(per * 3)) * scale));
  const shard = Math.max(1, Math.round((1 + Math.floor(per * 2)) * Math.min(2.2, scale)));
  const fabranium = bigBp >= 9000 ? (diff.rewardBp >= 16000 ? 2 : 1) : diff.rewardBp >= 22000 ? 1 : 0;
  const xp = Math.round((20 + per * 55) * scale);
  return {
    fishId: fish.id,
    sizeCm,
    fishQty,
    shard,
    fabranium,
    xp,
    bigBp,
    rewardBp: diff.rewardBp,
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
