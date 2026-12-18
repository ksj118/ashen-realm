/**
 * 4단계 — '검 강화하기' 규칙 단일 출처(클라이언트 연출 · 서버 판정 공용).
 *
 * 구간
 *  +0~+5   안전: 성공 확정(실패 없음)
 *  +6~+9   위험: 실패 시 유지 또는 -1 하락
 *  +10~+15 고강: 실패 시 유지 / 하락 / **파괴**
 *
 * 강화는 장비(gear.enhance)에 붙고, 파괴되면 핵심 재료가 환급되어
 * 슬롯('오버기어드') 영구 강화로 이어지는 순환을 만든다.
 *
 * 무기 아우라 단계는 클라이언트 렌더링(world2/avatar)과 칭호가 같이 본다.
 */

export const MAX_ENHANCE = 15;

export interface EnhanceRow {
  /** 현재 단계(+N)에서 +N+1 로 가는 시도 */
  level: number;
  /** 성공 확률 bp */
  successBp: number;
  /** 실패 시 유지 bp */
  keepBp: number;
  /** 실패 시 -1 단계 bp */
  dropBp: number;
  /** 실패 시 파괴 bp */
  destroyBp: number;
  gold: number;
  shard: number;
  fabranium: number;
}

/** +0 → +1 … +14 → +15 (15행). 안전 구간은 성공 100%. */
export const ENHANCE_ROWS: EnhanceRow[] = [
  { level: 0, successBp: 10000, keepBp: 0, dropBp: 0, destroyBp: 0, gold: 500, shard: 2, fabranium: 0 },
  { level: 1, successBp: 10000, keepBp: 0, dropBp: 0, destroyBp: 0, gold: 900, shard: 2, fabranium: 0 },
  { level: 2, successBp: 10000, keepBp: 0, dropBp: 0, destroyBp: 0, gold: 1400, shard: 3, fabranium: 0 },
  { level: 3, successBp: 10000, keepBp: 0, dropBp: 0, destroyBp: 0, gold: 2000, shard: 3, fabranium: 0 },
  { level: 4, successBp: 10000, keepBp: 0, dropBp: 0, destroyBp: 0, gold: 2700, shard: 4, fabranium: 0 },
  // +6~+9 위험 구간: 실패는 유지/하락으로만 갈린다(합 10000)
  { level: 5, successBp: 9000, keepBp: 700, dropBp: 300, destroyBp: 0, gold: 3500, shard: 5, fabranium: 0 },
  { level: 6, successBp: 8000, keepBp: 1200, dropBp: 800, destroyBp: 0, gold: 4400, shard: 6, fabranium: 0 },
  { level: 7, successBp: 7000, keepBp: 1700, dropBp: 1300, destroyBp: 0, gold: 5400, shard: 7, fabranium: 0 },
  { level: 8, successBp: 6000, keepBp: 2200, dropBp: 1800, destroyBp: 0, gold: 6500, shard: 8, fabranium: 0 },
  // +10~+15 고강: 실패에 파괴가 섞인다(합 10000)
  { level: 9, successBp: 5000, keepBp: 2000, dropBp: 1500, destroyBp: 1500, gold: 8000, shard: 10, fabranium: 1 },
  { level: 10, successBp: 4200, keepBp: 1800, dropBp: 1500, destroyBp: 2500, gold: 9800, shard: 12, fabranium: 1 },
  { level: 11, successBp: 3500, keepBp: 1700, dropBp: 1300, destroyBp: 3500, gold: 11800, shard: 14, fabranium: 1 },
  { level: 12, successBp: 2800, keepBp: 1600, dropBp: 1200, destroyBp: 4400, gold: 14000, shard: 16, fabranium: 2 },
  { level: 13, successBp: 2200, keepBp: 1400, dropBp: 1000, destroyBp: 5400, gold: 16500, shard: 18, fabranium: 2 },
  { level: 14, successBp: 1600, keepBp: 1200, dropBp: 900, destroyBp: 6300, gold: 19500, shard: 20, fabranium: 2 },
];

export function enhanceRow(level: number): EnhanceRow | null {
  const lv = Math.round(level);
  if (lv < 0 || lv >= MAX_ENHANCE) return null;
  return ENHANCE_ROWS[lv] ?? null;
}

export type EnhanceOutcome = 'success' | 'keep' | 'drop' | 'destroy';

/** 0~9999 난수로 결과를 정한다(서버가 난수를 만들어 넘긴다). */
export function rollEnhance(row: EnhanceRow, roll: number): EnhanceOutcome {
  const r = ((Math.round(roll) % 10000) + 10000) % 10000;
  const fail = Math.max(0, 10000 - row.successBp);
  // 실패 확률을 keep→drop→destroy 순서로 채운다. 표가 10000 을 넘으면 남는 확률은 버린다
  // (표 합계는 enhance.test.ts 가 10000 으로 강제한다).
  const keepBp = Math.min(row.keepBp, fail);
  const dropBp = Math.min(row.dropBp, Math.max(0, fail - keepBp));
  const destroyBp = Math.min(row.destroyBp, Math.max(0, fail - keepBp - dropBp));
  void destroyBp;
  if (r < row.successBp) return 'success';
  if (r < row.successBp + keepBp) return 'keep';
  if (r < row.successBp + keepBp + dropBp) return 'drop';
  return 'destroy';
}

/** 강화 단계의 공격력 배수(bp) — +3%/단계, +10에서 +10%, +15에서 +15% 추가. */
export function enhanceAtkPm(level: number): number {
  const lv = Math.max(0, Math.min(MAX_ENHANCE, Math.round(level)));
  let pm = 10000 + lv * 300;
  if (lv >= 10) pm += 1000;
  if (lv >= 15) pm += 1500;
  return pm;
}

/** 방어구 강화 — 생명력 +2%/단계, 방어 +3%/단계. */
export function enhanceHpPm(level: number): number {
  return 10000 + Math.max(0, Math.min(MAX_ENHANCE, Math.round(level))) * 200;
}
export function enhanceDfnPm(level: number): number {
  return 10000 + Math.max(0, Math.min(MAX_ENHANCE, Math.round(level))) * 300;
}

export interface AuraTier {
  tier: 0 | 1 | 2 | 3;
  name: string;
  /** 무기 주변 광채 색 */
  color: number;
  /** 두 번째 색(불꽃·번개) */
  color2: number;
  /** 파티클 밀도 */
  sparks: number;
  /** 무기 이름 접두 */
  prefix: string | null;
  desc: string;
}

export const AURA_TIERS: AuraTier[] = [
  { tier: 0, name: '기본', color: 0xffffff, color2: 0xffffff, sparks: 0, prefix: null, desc: '+0~+4 기본 무기' },
  { tier: 1, name: '마력', color: 0x6fd0ff, color2: 0x9be7ff, sparks: 6, prefix: null, desc: '+5~+9 푸른 마력 광채' },
  { tier: 2, name: '불꽃', color: 0xffa000, color2: 0xff5a1e, sparks: 12, prefix: '불꽃의', desc: '+10~+14 황금 불꽃 오라 + 무기 칭호' },
  { tier: 3, name: '심연', color: 0xa46bff, color2: 0x59e7ff, sparks: 18, prefix: '심연의', desc: '+15+ 심연 번개 오라 + 잔상 강화' },
];

export function auraTier(level: number): AuraTier {
  const lv = Math.max(0, Math.round(level));
  if (lv >= 15) return AURA_TIERS[3];
  if (lv >= 10) return AURA_TIERS[2];
  if (lv >= 5) return AURA_TIERS[1];
  return AURA_TIERS[0];
}

/** 강화 단계로 얻는 무기 칭호(+10 불꽃의, +15 심연의). */
export function enhanceTitle(level: number, weaponName: string): string | null {
  const aura = auraTier(level);
  return aura.prefix ? `${aura.prefix} ${weaponName}` : null;
}

/** 파괴 시 환급 — 잃은 장비 대신 슬롯 강화 재료가 돌아온다(순환). */
export function destroyRefund(level: number): { shard: number; fabranium: number } {
  const lv = Math.max(0, Math.min(MAX_ENHANCE, Math.round(level)));
  return { shard: 3 + lv, fabranium: Math.floor(lv / 3) };
}

// --------------------------------------------------------------------------- 오버기어드 슬롯
export const SLOT_MAX = 10;
export type GearSlot = 'weapon' | 'armor';

export interface SlotRule {
  slot: GearSlot;
  /** 현재 슬롯 레벨에서 +1 로 가는 비용 */
  level: number;
  gold: number;
  shard: number;
  fabranium: number;
  /** 이 단계까지 올렸을 때의 누적 효과(bp) */
  atkPm: number;
  hpPm: number;
  dfnPm: number;
}

export function slotRule(slot: GearSlot, level: number): SlotRule | null {
  const lv = Math.round(level);
  if (lv < 0 || lv >= SLOT_MAX) return null;
  const next = lv + 1;
  return {
    slot,
    level: lv,
    gold: 2000 + next * 1500,
    shard: 6 + next * 4,
    fabranium: next >= 6 ? 2 : next >= 3 ? 1 : 0,
    ...slotBonusPm(slot, next),
  };
}

/** 슬롯 레벨의 누적 스탯 보너스(bp). */
export function slotBonusPm(slot: GearSlot, level: number): { atkPm: number; hpPm: number; dfnPm: number } {
  const lv = Math.max(0, Math.min(SLOT_MAX, Math.round(level)));
  if (slot === 'weapon') return { atkPm: 10000 + lv * 200, hpPm: 10000, dfnPm: 10000 };
  return { atkPm: 10000, hpPm: 10000 + lv * 200, dfnPm: 10000 + lv * 250 };
}

export function applyPm(value: number, pm: number): number {
  return Math.round((value * pm) / 10000);
}
