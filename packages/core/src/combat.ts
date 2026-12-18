/**
 * 손컨 보스/수동 전투의 판정 계산 — 서버 권위 규칙과 같은 식을 쓴다.
 * (클라이언트 프로토타입에서는 로컬 판정이지만, 입력은 '의도'만 만들고
 *  피해·회피 성공 여부는 이 모듈이 계산한다.)
 */
import { BP, PM, mulDiv } from './math';
import { Rng } from './rng';
import type { Profile } from './builds';
import * as C from './content';

export interface BossPattern {
  id: string;
  name: string;
  telegraph_ms: number; // 예고 시간(700~1500ms)
  damage_pct: number; // 최대 HP 비례 피해(10000 = 100%)
  /** 위험 영역: 근접(melee)은 보스 앞쪽, 광역(aoe)은 전장 전체 */
  area: 'melee' | 'aoe' | 'line';
  cooldown_ms: number;
}

export const DODGE_INVULN_MS = 300; // 200~300ms
export const DODGE_COOLDOWN_MS = 2600; // 2~4s
export const GUARD_REDUCTION_BP = 6500; // 가드 중 피해 65% 감소

/** 보스별 패턴 2개 (1단계 프로토타입: 재의 군주 · 각성) */
export const BOSS_PATTERNS: Record<string, BossPattern[]> = {
  apex: [
    { id: 'cleave', name: '재의 일격', telegraph_ms: 1100, damage_pct: 2600, area: 'melee', cooldown_ms: 4200 },
    { id: 'nova', name: '잿불 폭발', telegraph_ms: 1450, damage_pct: 1800, area: 'aoe', cooldown_ms: 6800 },
  ],
  advanced: [
    { id: 'slam', name: '문지기의 강타', telegraph_ms: 950, damage_pct: 1100, area: 'melee', cooldown_ms: 3800 },
    { id: 'sweep', name: '심연의 파도', telegraph_ms: 1300, damage_pct: 800, area: 'line', cooldown_ms: 5600 },
  ],
  normal: [
    { id: 'hammer', name: '대장장이의 망치', telegraph_ms: 900, damage_pct: 1600, area: 'melee', cooldown_ms: 3600 },
    { id: 'spark', name: '불똥 세례', telegraph_ms: 1200, damage_pct: 1100, area: 'aoe', cooldown_ms: 5200 },
  ],
  tutorial: [
    { id: 'branch', name: '나뭇가지 휘두르기', telegraph_ms: 1200, damage_pct: 800, area: 'melee', cooldown_ms: 4200 },
    { id: 'seed', name: '씨앗 발사', telegraph_ms: 1350, damage_pct: 600, area: 'line', cooldown_ms: 6000 },
  ],
};

export interface PlayerHitResult {
  damage: number;
  crit: boolean;
  killed: boolean;
}

/** 플레이어 → 보스 타격(기본 공격/스킬). engine._hit과 같은 식. */
export function playerHit(
  prof: Profile,
  tier: number,
  boss: C.BossDef,
  rng: Rng,
  kind: 'atk' | 'skill',
  rampMs = 0,
): PlayerHitResult {
  const st = {
    atk: Math.max(1, mulDiv(prof.atk, C.TIER_ATK_PM[tier], PM)),
  };
  const mult = kind === 'skill' ? 2200 : 1000;
  let atk = mulDiv(st.atk, mult, PM);
  if (prof.single_bp) atk = mulDiv(atk, BP + prof.single_bp, BP);
  if (prof.ramp_pm) atk = mulDiv(atk, PM + mulDiv(prof.ramp_pm, Math.min(rampMs, 60_000), 60_000), PM);
  const defn = mulDiv(boss.dfn, PM - prof.pen_bp, PM);
  let dmg = Math.max(1, atk - defn);
  dmg = mulDiv(dmg, 920 + rng.below(161), 1000);
  let crit = false;
  if (rng.below(BP) < prof.crit_bp) {
    dmg = mulDiv(dmg, prof.crit_mult_bp, BP);
    crit = true;
  }
  return { damage: dmg, crit, killed: false };
}

/** 보스 → 플레이어 피해. 회피(무적)면 0, 가드면 감소. */
export function bossHit(
  pattern: BossPattern,
  hpMax: number,
  dfn: number,
  drBp: number,
  state: 'open' | 'dodging' | 'guarding',
): number {
  if (state === 'dodging') return 0;
  const perHit = Math.max(1, mulDiv(hpMax, pattern.damage_pct, 10000));
  let dmg = Math.max(1, perHit - dfn);
  dmg = mulDiv(dmg, BP - drBp, BP);
  if (state === 'guarding') dmg = mulDiv(dmg, BP - GUARD_REDUCTION_BP, BP);
  return dmg;
}

/** 손컨 승률 기대값(설계 목표선 확인용, 실제 판정에는 쓰지 않는다) */
export function hiddenWinRate(prof: Profile, bossId: string): number {
  const boss = C.BOSSES[bossId];
  return (boss.target_auto[0] + boss.target_auto[1]) / 200;
}
