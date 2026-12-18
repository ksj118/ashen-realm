/** 정수 수치 기반 — 부동소수 금지 원칙(sim/ashen/common.py와 동일). */

export const TICK_MS = 50;
export const BP = 10_000;
export const PM = 1_000;

/** 50ms 격자로 내림 정렬 */
export function q50(ms: number): number {
  return Math.floor(ms / TICK_MS) * TICK_MS;
}

/** 최소 50ms를 보장하며 50ms 격자로 정렬 */
export function q50min(ms: number): number {
  return Math.max(TICK_MS, q50(ms));
}

/** 정수 (a*b)/c — roundHalf=true면 반올림(파이썬 (v + c//2)//c), false면 버림 */
export function mulDiv(a: number, b: number, c: number, roundHalf = true): number {
  if (c === 0) throw new Error('mulDiv: c == 0');
  const neg = a < 0 !== b < 0;
  const av = Math.abs(a);
  const bv = Math.abs(b);
  const v = av * bv;
  const q = roundHalf ? Math.floor((v + Math.floor(c / 2)) / c) : Math.floor(v / c);
  return neg ? -q : q;
}

export function applyPm(value: number, permille: number): number {
  return mulDiv(value, permille, PM);
}

export function applyBp(value: number, bp: number): number {
  return mulDiv(value, bp, BP);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
