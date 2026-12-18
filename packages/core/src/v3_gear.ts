/**
 * ASHEN REALM v3.2 — PoE/디아블로식 랜덤 옵션 장비
 *
 *  - 4슬롯: 무기(weapon) · 갑옷(armor) · 반지(ring) · 목걸이(amulet)
 *  - 4등급: 일반(common, 1옵) · 희귀(rare, 2옵) · 영웅(epic, 3옵) · 전설(legend, 4옵)
 *  - 아이콘: public/art_v3/gear/{slot}_{1..4}.png (등급 1→일반, 4→전설)
 *  - 옵션 풀: 공격력% · 치명타율%p · 치명타피해% · 공격속도% · 쿨타임감소% · 속성피해%(화염/빙결/번개/암흑)
 *             보스·엘리트 추가피해% · 최대HP% · 방어력% · 흡혈% · 드랍률%
 *  - 강화(+0~+10): 옵션 수치 ×(1 + 강화*0.08). 골드 + 강화석 소모.
 *  - 분해: 골드 + 강화석 회수.
 */
import { Rng } from './rng';

export type GearSlot = 'weapon' | 'armor' | 'ring' | 'amulet';
export type GearGrade = 'common' | 'rare' | 'epic' | 'legend';
export type GearOptKey =
  | 'atkPct'
  | 'critRatePct'
  | 'critDmgPct'
  | 'atkSpeedPct'
  | 'cdrPct'
  | 'firePct'
  | 'icePct'
  | 'boltPct'
  | 'darkPct'
  | 'bossPct'
  | 'hpPct'
  | 'dfnPct'
  | 'leechPct'
  | 'dropPct';

export interface GearOpt {
  k: GearOptKey;
  /** 표시값(%). critRatePct 는 %p */
  v: number;
}

export interface GearItem {
  id: string;
  slot: GearSlot;
  grade: GearGrade;
  /** 장비 티어(1~5) — 지역·균열 단수에 따라 상승 */
  tier: number;
  /** 강화 단계 0~10 */
  enhance: number;
  opts: GearOpt[];
}

export const GEAR_SLOTS: { id: GearSlot; name: string; icon: string }[] = [
  { id: 'weapon', name: '무기', icon: '⚔' },
  { id: 'armor', name: '갑옷', icon: '🛡' },
  { id: 'ring', name: '반지', icon: '💍' },
  { id: 'amulet', name: '목걸이', icon: '📿' },
];
export const GEAR_SLOT_IDS: GearSlot[] = GEAR_SLOTS.map((s) => s.id);
export const GEAR_SLOT_BY_ID: Record<GearSlot, { id: GearSlot; name: string; icon: string }> = Object.fromEntries(GEAR_SLOTS.map((s) => [s.id, s])) as Record<
  GearSlot,
  { id: GearSlot; name: string; icon: string }
>;

export interface GearGradeDef {
  id: GearGrade;
  label: string;
  /** 등급 인덱스(1~4) — 아이콘 파일 번호 */
  iconIdx: number;
  /** 옵션 줄 수 */
  options: number;
  /** 옵션 수치 배수 (100 = ×1.00) */
  valuePm: number;
  color: string;
  basePrice: number;
  stones: number;
  /** 일반 사냥 드랍 기본 가중치(bp) */
  huntWeight: number;
}

export const GEAR_GRADES: GearGradeDef[] = [
  { id: 'common', label: '일반', iconIdx: 1, options: 1, valuePm: 100, color: '#b8c4d8', basePrice: 1300, stones: 1, huntWeight: 8350 },
  { id: 'rare', label: '희귀', iconIdx: 2, options: 2, valuePm: 122, color: '#5b9dff', basePrice: 9000, stones: 2, huntWeight: 1500 },
  { id: 'epic', label: '영웅', iconIdx: 3, options: 3, valuePm: 150, color: '#c078ff', basePrice: 45000, stones: 4, huntWeight: 140 },
  { id: 'legend', label: '전설', iconIdx: 4, options: 4, valuePm: 185, color: '#ffb347', basePrice: 230000, stones: 8, huntWeight: 10 },
];
export const GEAR_GRADE_ORDER: GearGrade[] = ['common', 'rare', 'epic', 'legend'];
export const GEAR_GRADE_BY_ID: Record<GearGrade, GearGradeDef> = Object.fromEntries(GEAR_GRADES.map((g) => [g.id, g])) as Record<GearGrade, GearGradeDef>;

export const GEAR_MAX_ENHANCE = 10;
/** 강화 1단계당 옵션 수치 가산 (8%p) */
export const GEAR_ENHANCE_GAIN_PM = 800;
/** 장비 보관 상한 */
export const GEAR_INV_CAP = 120;

export interface GearOptDef {
  key: GearOptKey;
  label: string;
  /** 티어1·일반 기준 최소/최대 (%) */
  lo: number;
  hi: number;
  weight: number;
  /** CP 가중치(1%당) */
  power: number;
  unit: '%' | '%p';
}

export const GEAR_OPTION_POOL: GearOptDef[] = [
  { key: 'atkPct', label: '공격력', lo: 3, hi: 6, weight: 120, power: 95, unit: '%' },
  { key: 'critRatePct', label: '치명타율', lo: 1, hi: 2.5, weight: 100, power: 130, unit: '%p' },
  { key: 'critDmgPct', label: '치명타 피해', lo: 5, hi: 11, weight: 100, power: 55, unit: '%' },
  { key: 'atkSpeedPct', label: '공격속도', lo: 2, hi: 5, weight: 90, power: 110, unit: '%' },
  { key: 'cdrPct', label: '쿨타임 감소', lo: 2, hi: 5, weight: 90, power: 110, unit: '%' },
  { key: 'firePct', label: '화염 피해', lo: 4, hi: 9, weight: 70, power: 55, unit: '%' },
  { key: 'icePct', label: '빙결 피해', lo: 4, hi: 9, weight: 70, power: 55, unit: '%' },
  { key: 'boltPct', label: '번개 피해', lo: 4, hi: 9, weight: 70, power: 55, unit: '%' },
  { key: 'darkPct', label: '암흑 피해', lo: 4, hi: 9, weight: 70, power: 55, unit: '%' },
  { key: 'bossPct', label: '보스·엘리트 추가피해', lo: 4, hi: 10, weight: 80, power: 70, unit: '%' },
  { key: 'hpPct', label: '최대 생명력', lo: 3, hi: 7, weight: 110, power: 45, unit: '%' },
  { key: 'dfnPct', label: '방어력', lo: 3, hi: 7, weight: 100, power: 35, unit: '%' },
  { key: 'leechPct', label: '흡혈', lo: 0.5, hi: 1.5, weight: 70, power: 190, unit: '%' },
  { key: 'dropPct', label: '드랍률', lo: 3, hi: 8, weight: 70, power: 30, unit: '%' },
];
export const GEAR_OPT_BY_KEY: Record<GearOptKey, GearOptDef> = Object.fromEntries(GEAR_OPTION_POOL.map((o) => [o.key, o])) as Record<GearOptKey, GearOptDef>;

const SLOT_BASE_NAMES: Record<GearSlot, Record<GearGrade, string>> = {
  weapon: { common: '낡은 철검', rare: '전투의 장검', epic: '비룡의 대검', legend: '심연의 마검' },
  armor: { common: '가죽 조끼', rare: '강철 갑주', epic: '룬 수호 갑옷', legend: '불멸의 성갑' },
  ring: { common: '구리 반지', rare: '은빛 인장', epic: '마력의 반지', legend: '균열의 황금반지' },
  amulet: { common: '뼈 목걸이', rare: '수호 부적', epic: '정령의 성물', legend: '심연의 성배' },
};

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function gearIconPath(item: Pick<GearItem, 'slot' | 'grade'>): string {
  const g = GEAR_GRADE_BY_ID[item.grade] ?? GEAR_GRADE_BY_ID.common;
  return `gear/${item.slot}_${g.iconIdx}.png`;
}

export function gearBaseName(item: Pick<GearItem, 'slot' | 'grade'>): string {
  return SLOT_BASE_NAMES[item.slot]?.[item.grade] ?? '장비';
}

export function gearDisplayName(item: GearItem, withEnhance = true): string {
  const enh = withEnhance && item.enhance > 0 ? ` +${item.enhance}` : '';
  return `${gearBaseName(item)}${enh}`;
}

export function gearGradeLabel(grade: GearGrade): string {
  return GEAR_GRADE_BY_ID[grade]?.label ?? grade;
}

/** 강화 배수(10000 = 100%) */
export function gearEnhancePm(item: GearItem): number {
  return 10000 + GEAR_ENHANCE_GAIN_PM * Math.max(0, Math.min(GEAR_MAX_ENHANCE, Math.floor(item.enhance)));
}

/** 강화 반영 실효 옵션 수치 */
export function gearEffectiveOpts(item: GearItem): GearOpt[] {
  const pm = gearEnhancePm(item);
  return item.opts.map((o) => ({ k: o.k, v: round1((o.v * pm) / 10000) }));
}

export function gearOptText(o: GearOpt): string {
  const def = GEAR_OPT_BY_KEY[o.k];
  const label = def ? def.label : o.k;
  return `${label} +${o.v}${def?.unit ?? '%'}`;
}

/** 전투력 기여도(정렬·비교용 점수) */
export function gearPower(item: GearItem): number {
  let p = 0;
  for (const o of gearEffectiveOpts(item)) {
    const def = GEAR_OPT_BY_KEY[o.k];
    p += (def?.power ?? 40) * o.v;
  }
  return Math.round(p * (1 + 0.12 * (Math.max(1, item.tier) - 1)));
}

export interface GearTotals {
  atkPct: number;
  critRatePct: number;
  critDmgPct: number;
  atkSpeedPct: number;
  cdrPct: number;
  firePct: number;
  icePct: number;
  boltPct: number;
  darkPct: number;
  bossPct: number;
  hpPct: number;
  dfnPct: number;
  leechPct: number;
  dropPct: number;
  count: number;
}

export function emptyGearTotals(): GearTotals {
  return {
    atkPct: 0,
    critRatePct: 0,
    critDmgPct: 0,
    atkSpeedPct: 0,
    cdrPct: 0,
    firePct: 0,
    icePct: 0,
    boltPct: 0,
    darkPct: 0,
    bossPct: 0,
    hpPct: 0,
    dfnPct: 0,
    leechPct: 0,
    dropPct: 0,
    count: 0,
  };
}

export function aggregateGear(items: GearItem[]): GearTotals {
  const t = emptyGearTotals();
  for (const it of items) {
    t.count += 1;
    for (const o of gearEffectiveOpts(it)) {
      (t as unknown as Record<string, number>)[o.k] = round1(((t as unknown as Record<string, number>)[o.k] ?? 0) + o.v);
    }
  }
  return t;
}

/** 일반 사냥터 드랍 등급 가중치(bp 합 10000) */
export function huntGradeWeights(tier: number): Record<GearGrade, number> {
  const t = Math.max(1, Math.min(5, Math.floor(tier)));
  const common = 8350 - (t - 1) * 180;
  const rare = 1500 + (t - 1) * 110;
  const epic = 140 + (t - 1) * 45;
  const legend = 10 + (t - 1) * 25;
  return { common, rare, epic, legend };
}

/** 《심연의 균열》 단수별 드랍 등급 가중치 — 단수가 높을수록 희귀~전설↑ */
export function riftGradeWeights(stage: number): Record<GearGrade, number> {
  const s = Math.max(1, Math.min(100, Math.floor(stage)));
  return {
    common: Math.max(450, 6600 - s * 120),
    rare: 2300 + s * 34,
    epic: 180 + s * 42,
    legend: 8 + s * 9,
  };
}

/** 균열 단수 → 장비 티어(1~5) */
export function riftGearTier(stage: number): number {
  return Math.min(5, 1 + Math.floor((Math.max(1, Math.min(100, Math.floor(stage))) - 1) / 20));
}

export function pickWeighted<T extends { weight: number }>(rng: Rng, list: T[]): T {
  const total = list.reduce((a, x) => a + x.weight, 0);
  let roll = rng.below(Math.max(1, total));
  for (const x of list) {
    roll -= x.weight;
    if (roll < 0) return x;
  }
  return list[list.length - 1];
}

export function rollGrade(rng: Rng, weights: Record<GearGrade, number>): GearGrade {
  const total = GEAR_GRADE_ORDER.reduce((a, g) => a + Math.max(0, weights[g] ?? 0), 0);
  let roll = rng.below(Math.max(1, Math.round(total)));
  for (const g of GEAR_GRADE_ORDER) {
    roll -= Math.max(0, weights[g] ?? 0);
    if (roll < 0) return g;
  }
  return 'common';
}

export interface RollGearOpts {
  tier?: number;
  slot?: GearSlot;
  gradeWeights?: Record<GearGrade, number>;
  forceGrade?: GearGrade;
  /** 옵션 수치 배수(1 = 기본). 균열 단수에 따라 1 이상으로 상승 */
  boost?: number;
}

/** 랜덤 옵션 장비 1개 생성 */
export function rollGear(rng: Rng, opts: RollGearOpts = {}): GearItem {
  const tier = Math.max(1, Math.min(5, Math.floor(opts.tier ?? 1)));
  const grade = opts.forceGrade ?? rollGrade(rng, opts.gradeWeights ?? { common: 8350, rare: 1500, epic: 140, legend: 10 });
  const gdef = GEAR_GRADE_BY_ID[grade];
  const slot = opts.slot ?? GEAR_SLOT_IDS[rng.below(GEAR_SLOT_IDS.length)];
  const boost = Math.max(0.5, opts.boost ?? 1);
  const tierMul = 1 + 0.14 * (tier - 1);
  const pool = [...GEAR_OPTION_POOL];
  const lines: GearOpt[] = [];
  const n = Math.min(gdef.options, pool.length);
  for (let i = 0; i < n; i++) {
    const pick = pickWeighted(rng, pool);
    pool.splice(pool.indexOf(pick), 1);
    const span = pick.hi - pick.lo;
    const raw = pick.lo + (span * rng.below(1001)) / 1000;
    const v = Math.max(0.1, round1(raw * (gdef.valuePm / 100) * tierMul * boost));
    lines.push({ k: pick.key, v });
  }
  const hex = (rng.u64() & 0xffffffffffffn).toString(16).padStart(12, '0');
  return { id: `g_${hex}`, slot, grade, tier, enhance: 0, opts: lines };
}

export function gearBasePrice(item: GearItem): number {
  const g = GEAR_GRADE_BY_ID[item.grade] ?? GEAR_GRADE_BY_ID.common;
  return Math.round(g.basePrice * (1 + 0.15 * (Math.max(1, item.tier) - 1)) * (1 + 0.1 * Math.max(0, item.enhance)));
}

/** 분해 시 회수: 골드 + 강화석 */
export function dismantleValue(item: GearItem): { gold: number; stones: number } {
  const g = GEAR_GRADE_BY_ID[item.grade] ?? GEAR_GRADE_BY_ID.common;
  const gold = Math.round(gearBasePrice(item) * 0.3 + 150 * (1 + 0.2 * (item.tier - 1)));
  const stones = g.stones + Math.max(0, Math.floor(item.enhance / 2));
  return { gold, stones };
}

/** 다음 강화 비용(골드 + 강화석). 최대면 null */
export function gearEnhanceCost(item: GearItem): { gold: number; stones: number; next: number } | null {
  if (item.enhance >= GEAR_MAX_ENHANCE) return null;
  const next = item.enhance + 1;
  const gold = Math.round(650 * Math.pow(1.58, item.enhance) * (1 + 0.18 * (Math.max(1, item.tier) - 1)));
  const stones = 1 + Math.floor(next / 2);
  return { gold, stones, next };
}

/** 장비 정규화(서버·클라 공통 — 알 수 없는 값 제거) */
export function normalizeGearItem(raw: unknown): GearItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<GearItem>;
  if (typeof r.id !== 'string' || !r.id) return null;
  if (!GEAR_SLOT_IDS.includes(r.slot as GearSlot)) return null;
  if (!GEAR_GRADE_ORDER.includes(r.grade as GearGrade)) return null;
  const tier = Math.max(1, Math.min(5, Math.floor(Number(r.tier ?? 1))));
  const enhance = Math.max(0, Math.min(GEAR_MAX_ENHANCE, Math.floor(Number(r.enhance ?? 0))));
  const opts: GearOpt[] = [];
  const seen = new Set<string>();
  for (const o of Array.isArray(r.opts) ? r.opts : []) {
    if (!o || typeof o !== 'object') continue;
    const k = (o as GearOpt).k;
    if (!GEAR_OPT_BY_KEY[k] || seen.has(k)) continue;
    const v = Number((o as GearOpt).v);
    if (!Number.isFinite(v) || v <= 0) continue;
    seen.add(k);
    opts.push({ k, v: round1(Math.min(999, v)) });
  }
  if (!opts.length) return null;
  return { id: r.id, slot: r.slot as GearSlot, grade: r.grade as GearGrade, tier, enhance, opts: opts.slice(0, 4) };
}
